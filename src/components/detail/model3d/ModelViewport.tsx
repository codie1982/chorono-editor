'use client'
import { ModelQuickAppearance, type ModelQuickAppearanceContent } from './quickAppearance/ModelQuickAppearance'
import { meshDragForModifiers, useModelMeshGesture, type ModelMeshInteraction } from './useModelMeshGesture'
import { shortcutRegistry } from '@/lib/shortcuts'
import { matchesMeshGesture } from '@/lib/model3d/modeling/poly/meshToolShortcuts'
import type { ModelToolbarActions, ModelToolbarBindings } from './toolbars/modelToolbars'
import { useModelCreation } from './creation/useModelCreation'
import { ModelCreationPanel } from './creation/ModelCreationPanel'
import { ModelCameraStrip } from './ModelCameraStrip'
import { ModelMotionGhost, ModelMotionPath } from './ModelMotionOverlays'
import { ModelCreationWire } from './creation/ModelCreationWire'
import { ModelCreationDimensions } from './creation/ModelCreationDimensions'

import { useModelEdgePath } from './useModelEdgePath'
import { isModelRingLoopModifier } from '@/lib/model3d/modeling/poly/meshToolShortcuts'

import { nextModelGridMode } from '@/lib/model3d/measurement/gridSpacing'
import { objectMeshSnapshot } from '@/lib/model3d/modeling/poly/editableMesh'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { prepareModelObjectCopy,prepareInstanceCopy } from '@/lib/editor/geometryAuthoring/Model3DObjectCopyActions'
import { acceptTextureDrag, droppedTexture } from '@/components/panels/assets/textureAssetDrag'
import type { Asset } from '@/lib/asset/types'
import type { ModelTextureAssignment } from '@/lib/model3d/texture/modelTextureSets'
import type { TextureFaceHit } from '@/lib/model3d/texture/textureFaceIds'
import type { Model3DData, Model3DResource } from '@/lib/model3d/types'
import type { ModelGizmo, ModelInspection, ModelResourceLookup, ModelSelection, ModelTextureSurfaceTarget, ModelViewCamera } from '@/lib/model3d/inspection/types'
import { cameraForGesture, type CameraGestureMode } from '@/lib/model3d/source/cameraGesture'
import { inspectionPointerMode, MODEL_VIEW_LABELS, modelViewPreset, modelViewPresetForKey, type ModelViewPreset } from '@/lib/model3d/inspection/viewPresets'
import { PointerGestureSession, type PointerGestureSample } from '@/components/canvas/interactions/PointerGestureSession'
import { gizmoAxisDelta, modelGizmoEdit, modelGizmoSource, ModelViewportEditSession, type ModelViewportEdit, type ModelViewportCommandDrag } from './ModelViewportEditSession'
import { ModelViewportToolbar, type ModelViewportMenu } from './ModelViewportToolbar'
import { ModelToolIcon } from './ModelViewportTools'
import { ModelViewportQuickMenu } from './ModelViewportQuickMenu'
import type { ViewportFrame } from '@/lib/model3d/inspection/viewportFrame'
import type { ViewportMenuPoint } from './viewportQuickMenuLayout'
import type { ModelViewportLayoutControls } from './ModelViewportLayout'
import { readViewportGraphics } from './modelViewportGraphics'
import { MODEL_VIEWPORT_CLIP, resolveModelViewportDefaults, type ModelViewportProfile, type ModelViewportPanePreferences } from './modelViewportPreferences'
import { ModelSelectionControls, ModelSelectionRegion, type ModelSelectionStyle } from './ModelSelectionControls'
import { SelectionRegionSession } from '@/components/canvas/interactions/SelectionRegionSession'
import { selectionModeForModifiers, type SelectionMode, type SelectionRegion } from '@/lib/selection/selectionGesture'
import type { SelectionContainMode } from '@/lib/selection/canvasShapes'
import { MODEL_INSTANCE_NODE_ID, modelSelectionFromKey, modelSelectionKey } from '@/lib/model3d/inspection/modelSelection'
import { ModelViewCube } from './ModelViewCube'
import { isModelNavigationTool, MODEL_VIEWPORT_TOOLS, modelPrimaryNavigation, modelViewportToolForKey, type ModelViewportTool } from '@/lib/model3d/inspection/viewportTools'
import { appendPolyEdit } from '@/lib/model3d/modeling/poly/editPolyActions'
import { modelMovePlaneDelta, modelMovePlanes, type ModelMovePlane } from '@/lib/model3d/inspection/modelMovePlane'
import { pointInFrame, sampledPointFrame } from '@/lib/model3d/links/pointFrame'
import { modelScenePivot, moveModelScenePivot, transformSelection, type ModelAxis, type ModelScenePivot, type ModelTransformTool } from '@/lib/model3d/inspection/transformSelection'

import { modelAxes, modelGizmoOffset, modelSceneBasis, modelTransformSpaces, type ModelTransformSpace } from '@/lib/model3d/inspection/modelTransformSpace'
import { transformPolyOffsets, weightedPolyOffsets } from '@/lib/model3d/modeling/poly/polySoftSelection'
import { SHAPE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/creation/nativeShapeSource'
import { PRIMITIVE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { ModelWorkspace } from './modelWorkspaces'
import type { ModelClipEditor } from '../ModelContentTimeline'
import { panCamera, rollCamera, zoomCamera } from '@/lib/model3d/inspection/cameraNavigation'
import { formatModelLength, modelMeasurement, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { visibleGridStep } from '@/lib/model3d/measurement/gridSpacing'
import { modelViewportDisplays, readViewportDisplay, type ModelViewportDisplay } from '@/lib/model3d/inspection/viewportDisplay'
import { ModelViewportDefaultsControls, ModelViewportLayoutSettings, ModelViewportSettings } from './ModelViewportSettings'
import { ModelDesktopSettings } from './ModelDesktopSettings'
import { ModelCursorControls } from './ModelCursorControls'
import { defaultModelCursor } from './modelCursorPreferences'
import { useModelViewportCursor } from './useModelViewportCursor'
import { modelCursorStyle, modelMeshCursor } from './modelCursorGlyphs'
import { ModelSnapMark } from './ModelSnapMark'
import { useOpenDesktopSettings } from '@/components/desktop/settings/DesktopSettingsScope'
import { ModelAddMenu, modelCreationGroups, type ModelAddAsset } from './ModelAddMenu'
import { ModelEmitterViewportOverlay } from './simulation/ModelEmitterViewportOverlay'
import type { ModelSimulationRuntime } from './simulation/ModelSimulationPanel'
import type { ModelEmitterProjection } from '@/lib/model3d/inspection/types'
import { ModelTransformOverlay } from './ModelTransformOverlay'
import { viewportFrameSize, viewportOverscanCamera } from '@/lib/model3d/inspection/viewportFrame'
import { polySelectionVertexIds, type PolyEditSelection, type PolyProjection } from '@/lib/model3d/modeling/poly/editSelection'
import { polySoftWeights } from '@/lib/model3d/modeling/poly/polySoftSelection'
import type { MeshSoftSelection } from '@/lib/geometry/selection/softSelection'


import { ModelPolyOverlay } from './ModelPolyOverlay'
import { meshModeShortcuts } from '@/lib/model3d/modeling/poly/editModeShortcuts'
import { hasModelSceneTarget, MODEL_CAMERA_CLIPPING_DEFAULTS, MODEL_LIGHT_TYPES, SCENE_OBJECT_SELECTION_INSTANCE, updateSceneObject, viewFromCamera, type ModelLightType } from '@/lib/model3d/source/modelSceneObjects'
import { viewFromSceneLight } from '@/lib/model3d/inspection/sceneLightView'
import { moveScenePointInView, projectScenePoint, scenePointGizmo } from '@/lib/model3d/inspection/sceneTargetProjection'
import { ModelSceneAimHandle } from './ModelSceneAimHandle'
import { ModelingViewportControls, type ModelingContextControls } from './ModelingViewportControls'
import { ModelSnapButton } from './ModelSnapControls'
import { defaultModelSnap, modelSnapGridStep, modelSnapRange, type ModelSnapSettings } from '@/lib/model3d/modeling/object-tools/modelSnapSettings'
import { prepareModelSnapEdit } from './modelSnapEdit'
import type { ModelArrayTool } from './ModelObjectArrayTool'
import { snapIncrement } from '@/lib/snap/snapIncrement'
import { constructionPoint, type ConstructionPlane } from '@/lib/model3d/modeling/creation/constructionGeometry'
import { modelScenePlacementMatrix } from '@/lib/model3d/modeling/object-tools/modelPlacementMatrix'
import { Vector3 } from 'three'
import type { useModelObjectTools } from './ModelObjectToolsPanel'
import { createPortal } from 'react-dom'
import { PanelOwnerDocument, usePanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import { WelcomeIcon } from '@/components/welcome/WelcomeIcon'
import DropdownButton, { type ToolbarMenuSection } from '@/components/TopToolbar/DropdownButton'
import { editorMenuAction } from '@/components/desktop/DesktopMenuBar'
import type { MenuActionItem } from '@/components/ui/ContextMenu'
import { modelViewportViewMenu, type ModelViewportContextActions } from './modelViewportContextMenu'
import { ModelObjectArrayPreview } from './ModelObjectArrayPreview'
import type { ModelAxisSnap } from '@/lib/model3d/modeling/object-tools/modelAxisSnap'
import { useModelWeightPaint, type ModelWeightPaint } from './rig/useModelWeightPaint'
import { ModelWeightPaintLegend, ModelWeightPaintOverlay } from './rig/ModelWeightPaintOverlay'
import type { SkinScreenVertex } from '@/lib/model3d/modeling/organic/nativeWeightBrush'
import { ModelRigDiagnostic, ModelRigOverlay } from './rig/ModelRigWorkspace'
import { ModelBoneAuthoringOverlay, type ModelBoneViewportControls } from './rig/ModelBoneAuthoringOverlay'
import type { ModelRigProjection } from '@/lib/model3d/inspection/types'
import type { ModelRigPreview } from '@/lib/model3d/rig/modelRigPreview'
import { uvComponentIds } from '@/lib/model3d/uv/uvTopology'
import { pickUvViewportComponent, uvViewportComponentsInRegion } from '@/lib/model3d/uv/uvViewportSelection'
import { ModelUvViewportOverlay, type ModelUvViewportSelection } from './uv/ModelUvViewportOverlay'
import { ModelUvGizmoOverlay, type UvGizmoControls } from './uv/ModelUvGizmoOverlay'
import type { ModelUvScreenFace } from '@/lib/model3d/inspection/modelUvLayout'
import styles from './ModelViewport.module.css'
import { useModelSurfacePaint, type ModelSurfacePaint } from './texture/useModelSurfacePaint'

export type ModelDuplicationRequest = { kind: ModelArrayTool | 'mirror'; consume(): void }

const componentSelectionTools = MODEL_VIEWPORT_TOOLS.filter(({ id }) => id === 'select' || isModelNavigationTool(id))

/** One inspection pane over a shared model resource. Its local view and source
 * preview borrow the authored scene without writing it. Source operations use
 * explicit commands. Hidden panes suspend drawing and release pointer owners. */
export function ModelViewport({ model, resource, lookup, selection, selections, isolated, sceneFrameRequest, sceneTargetSelected, onScenePivotSelect, onSelect, onSelectMany, pane, onPaneChange, controls, index, onUseView, onActiveView, workspace, defaults, onDefaultsChange, initialProjection, toolbarBindings, quickAppearance,
  onMeasurementChange, sourceDisabled: draftDisabled, onSelectAll, onDeleteSelected, onOpenContextMenu, onOpenMeshContextMenu, onSelectAllComponents,
  addAssets, candidate, onCandidate, canAddPrimitive, canAddModel, canAddSceneObject, onCreated, onCreationActive, onAddModel, onAddCamera, onAddLight, editSelection, onEditPick, softSelection, onExitEditMode, outputAspect = 1,
  desktop, desktopSceneTools, toolsHost, modelingContext, modelingMenu, duplicationRequest, objectToolsSession, onOpenObjectTool, onOpenSnap, materialMenu, onMaterial, onRender, contextLabel, rigView, rigInstanceId, rigPreview, onPoseDriverMeasurement, nativeRig, manualRig, uvPreview, uvSelection, uvGizmo, uvChecker, surfacePaint, textureFacePick, textureDrop, weightPaint, emitterEditor, meshInteraction, animationOverlays, sequencePreview }: {
  desktop?: boolean; toolsHost?: HTMLDivElement | null; pane: ModelViewportPanePreferences; onPaneChange(patch: Partial<ModelViewportPanePreferences>): void
  onOpenSnap(): void
  toolbarBindings?: ModelToolbarBindings; quickAppearance?: ModelQuickAppearanceContent; meshInteraction?: ModelMeshInteraction
  defaults: ModelViewportProfile; onDefaultsChange(patch: ModelViewportProfile): void; initialProjection: ModelViewCamera['projection']
  desktopSceneTools?: ToolbarMenuSection
  emitterEditor?: ModelSimulationRuntime
  controls: ModelViewportLayoutControls; index: number
  model: ModelClipEditor; resource?: Model3DResource; lookup: ModelResourceLookup; selection?: ModelSelection; selections: readonly ModelSelection[]; isolated?: readonly ModelSelection[];
  sceneFrameRequest?: { id: string; complete(): void }
  sceneTargetSelected?: boolean; onScenePivotSelect?(field: ModelScenePivot): void
  onSelect(s?: ModelSelection, mode?: SelectionMode): void; onSelectMany(s: readonly ModelSelection[], mode: SelectionMode): void;
  onUseView(camera: ModelViewCamera): void; onActiveView?(camera: ModelViewCamera): void; workspace: ModelWorkspace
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
  animationOverlays?: { paths: boolean; ghost: boolean }
  sequencePreview?: { cameraId: string; data: Model3DData }
  softSelection?: MeshSoftSelection
  onExitEditMode?(): void
  modelingContext?: ModelingContextControls
  modelingMenu?: readonly ToolbarMenuSection[]
  duplicationRequest?: ModelDuplicationRequest
  objectToolsSession: ReturnType<typeof useModelObjectTools>
  onOpenObjectTool(kind: ModelDuplicationRequest['kind']): void
  onMaterial?(): void; materialMenu?(close: () => void): ReactNode; onRender(): void
  contextLabel?: string
  rigView?: boolean
  rigInstanceId?: string
  rigPreview?: ModelRigPreview
  onPoseDriverMeasurement?(value: ModelRigProjection['poseDriverMeasurement']): void
  manualRig?: ModelBoneViewportControls
  nativeRig?: { objectId?: string; activeBone?: string; data?: Model3DData; draftBones?: readonly string[]; onHelper?(id: string): void
    imported?: ModelInspection['importedRig']; loopMesh?: import('@/lib/model3d/modeling/poly/meshSnapshot').MeshSnapshot
    loopEdges?: ReadonlySet<string> }
  uvPreview?: Model3DData
  uvSelection?: ModelUvViewportSelection
  uvGizmo?: UvGizmoControls
  uvChecker?: ModelInspection['uvTexturePreview']
  surfacePaint?: ModelSurfacePaint
  weightPaint?: ModelWeightPaint
  textureFacePick?: { target: ModelTextureSurfaceTarget; onPick(hit: TextureFaceHit, mode: SelectionMode): void }
  textureDrop?: { assets: readonly Asset[]; onDrop(target: ModelTextureAssignment, image: Asset): void; onMiss(): void }
}) {
  const canvas = useRef<HTMLCanvasElement>(null), host = useRef<HTMLDivElement>(null), area = useRef<HTMLDivElement>(null), latest = useRef(model)
  const overscanCanvas = useRef<HTMLCanvasElement>(null)
  latest.current = model
  const currentEditSelection = useRef(editSelection)
  currentEditSelection.current = editSelection
  const [areaSize, setAreaSize] = useState({ width: 600, height: 400 }), [gizmo, setGizmo] = useState<ModelGizmo | null>(null), [error, setError] = useState<string | null>(null)
  const [emitterProjection, setEmitterProjection] = useState<readonly ModelEmitterProjection[]>([])
  const [renderRevision, setRenderRevision] = useState(0)
  const [menu, setMenu] = useState<ModelViewportMenu | null>(null)
  const openSettings = useOpenDesktopSettings()
  const transformSpace = pane.transformSpace ?? 'scene'
  const effective = resolveModelViewportDefaults(pane, defaults, initialProjection)
  const cursorPreferences = defaults.cursor ?? defaultModelCursor
  const { toolbar, showGrid, projection } = effective
  const [quickMenu, setQuickMenu] = useState<{ pointer?: ViewportMenuPoint }>()
  const pointer = useRef<ViewportMenuPoint>()
  const [sourceRemoved, setSourceRemoved] = useState(false)
  const safeArea = pane.safeArea ?? false, frameShape = pane.frameShape ?? 'fill'
  const setSafeArea = (safeArea: boolean) => onPaneChange({ safeArea })
  const setFrameShape = (frameShape: ViewportFrame) => onPaneChange({ frameShape })
  const [safeFrame, setSafeFrame] = useState(workspace === 'render')
  const viewNear = pane.clipNear ?? MODEL_CAMERA_CLIPPING_DEFAULTS.near
  const viewFar = pane.clipFar ?? MODEL_CAMERA_CLIPPING_DEFAULTS.far
  const setClipNear = (clipNear: number) => onPaneChange({ clipNear })
  const setClipFar = (clipFar: number) => onPaneChange({ clipFar })
  const [hoveredAxis, setHoveredAxis] = useState<ModelAxis | null>(null), [activeAxis, setActiveAxis] = useState<ModelAxis | null>(null)
  const snapSettings = pane.snap ?? defaultModelSnap
  const [snapHit, setSnapHit] = useState<ModelAxisSnap>()
  const [gridCursor, setGridCursor] = useState<{ x: number; y: number }>()
  const previousSnap = useRef(snapSettings)
  const { tool: activeObjectTool, line, close: closeObjectTool, arrayPreview, mirrorPreview } = objectToolsSession
  const arrayTool = activeObjectTool && activeObjectTool !== 'clone' && activeObjectTool !== 'mirror' ? activeObjectTool : undefined
  const mirrorOpen = activeObjectTool === 'mirror'
  const duplicationData = model.editor.getCommittedScene().layers[0].model3d!
  const displayedFrame = safeFrame ? 'output' : frameShape
  const size = viewportFrameSize(areaSize.width, areaSize.height, displayedFrame, outputAspect)
  const overscan = workspace === 'render' && safeFrame && (areaSize.width - size.width > 0.5 || areaSize.height - size.height > 0.5)
  const display = effective.display, cleanPreview = display === 'realtime'
  const rigThumbnail = !!controls.onPromote
  const sourceDisabled = draftDisabled || cleanPreview || rigThumbnail
  const [requestedTool, setTool] = useState<ModelViewportTool>('select')
  const editingTool = useRef<ModelViewportTool>('select'), zHeld = useRef(false)
  const inspectionTask = rigView || workspace !== 'modeling' && workspace !== 'animation' && workspace !== 'render'
  const uvWorkspace = workspace === 'uv'
  const sourceData = sequencePreview?.data ?? nativeRig?.data ?? uvPreview ?? model.previewLayer.model3d!, measurement = modelMeasurement(sourceData)
  const inspectTarget = rigView ? isolated?.[0] : uvWorkspace ? selection : undefined
  const inspectionFocusKey = inspectTarget ? modelSelectionKey(inspectTarget) : undefined
  const framedInspectionTarget = useRef<string>()
  const sources = (uvWorkspace || rigView ? undefined : sourceData.sceneObjects?.objects) ?? []
  const previewSource = sources.find(object => object.kind !== 'point' && object.id === (sequencePreview?.cameraId ?? pane.sourceId))
  const sourceClipping = previewSource?.kind === 'camera'
    ? previewSource.clipping ?? (safeFrame ? MODEL_CAMERA_CLIPPING_DEFAULTS : undefined) : undefined
  const clipNear = sourceClipping?.near ?? viewNear
  const clipFar = sourceClipping?.far ?? viewFar
  const selectedSceneObject = selection?.instanceId === SCENE_OBJECT_SELECTION_INSTANCE ? sources.find(object => object.id === selection.nodeId) : undefined
  const localPoint = selectedSceneObject?.kind === 'point' && selectedSceneObject.parent ? selectedSceneObject : undefined
  const pointFrame = useMemo(() => {
    if (!localPoint) return
    try { return sampledPointFrame(localPoint, sourceData, resource, lookup) }
    catch { return undefined } // The renderer reports unavailable parent resources.
  }, [localPoint, sourceData, resource, lookup])
  const hasSceneTarget = hasModelSceneTarget(selectedSceneObject)
  const targetSelected = hasSceneTarget && sceneTargetSelected === true
  const availableTools = (inspectionTask || editSelection && editSelection.mode !== 'object') && !uvGizmo
    ? componentSelectionTools : MODEL_VIEWPORT_TOOLS
  const tools = selectedSceneObject
    ? availableTools.filter(item => item.id !== 'scale' && !((targetSelected || selectedSceneObject.kind === 'point') && item.id === 'rotate'))
    : availableTools
  const tool = tools.some(item => item.id === requestedTool) ? requestedTool : 'select'
  const projectionTool = tool === 'rotate' || tool === 'scale' ? tool : 'move'
  const [selectionStyle, setSelectionStyle] = useState<ModelSelectionStyle>('box'), [containment, setContainment] = useState<SelectionContainMode>('touching')
  const [selectionRegion, setSelectionRegion] = useState<SelectionRegion | null>(null)
  const [polyProjection, setPolyProjection] = useState<PolyProjection | null>(null)
  const [uvScreenFaces, setUvScreenFaces] = useState<readonly ModelUvScreenFace[]>([])
  const uvPicking = uvSelection?.picking
  const uvRegionAvailable = uvPicking && !sourceDisabled && !!resource?.inspector?.projectUvFaces && !!resource.inspector.pickUvFace
  const emitterPick = !sourceDisabled ? emitterEditor?.pick : undefined
  const emitterSources = emitterEditor?.sources
  const [jointPoints, setJointPoints] = useState<ModelRigProjection | null>(null)
  const poseDriverMeasurement = jointPoints?.poseDriverMeasurement
  useEffect(() => onPoseDriverMeasurement?.(poseDriverMeasurement), [onPoseDriverMeasurement, poseDriverMeasurement])
  const gesture = useRef<{ dispose?(): void; cancel(...args: never[]): void } | null>(null)
  const changeTransformSpace = (space: ModelTransformSpace) => {
    if (space === transformSpace) return
    gesture.current?.cancel()
    setActiveAxis(null); setHoveredAxis(null); setSnapHit(undefined)
    onPaneChange({ transformSpace: space })
  }
  const nativeGesture = useRef<{ start: ModelViewCamera } | null>(null)
  const inspectionCamera = useMemo(() => pane.camera.projection === projection ? pane.camera : { ...pane.camera, projection }, [pane.camera, projection])
  const currentCamera = useRef(inspectionCamera), changePane = useRef(onPaneChange)
  changePane.current = onPaneChange
  const renderCameraId = workspace === 'render' ? sourceData.sceneObjects?.activeCameraId : undefined
  useEffect(() => {
    if (workspace === 'render') changePane.current({ sourceId: renderCameraId, pointDirection: undefined })
  }, [workspace, renderCameraId])
  const viewedCamera = useMemo(() => previewSource?.kind === 'camera' ? viewFromCamera(previewSource) : previewSource?.kind === 'light'
    ? viewFromSceneLight(previewSource, inspectionCamera, pane.pointDirection && modelViewPreset(inspectionCamera, pane.pointDirection)) : inspectionCamera,
  [previewSource, inspectionCamera, pane.pointDirection])
  useLayoutEffect(() => {
    if (controls.active && controls.visible) onActiveView?.(viewedCamera)
  }, [controls.active, controls.visible, onActiveView, viewedCamera])
  const viewName = previewSource?.name ?? MODEL_VIEW_LABELS[pane.preset ?? viewedCamera.projection]
  useEffect(() => setSnapHit(undefined), [selection?.nodeId, viewedCamera, editSelection?.mode])
  currentCamera.current = viewedCamera
  const emitCamera = (next: ModelViewCamera, preset?: ModelViewPreset) => {
    currentCamera.current = next; setSourceRemoved(false)
    const override = preset || next.projection !== projection ? next.projection : pane.projection
    changePane.current({ camera: next, projection: override, sourceId: undefined, preset, pointDirection: undefined })
  }
  const gridStep = modelSnapGridStep(snapSettings, measurement)
  useEffect(() => setGridCursor(undefined), [viewedCamera, gridStep, workspace, size.width, size.height])
  const gridAvailable = workspace !== 'render' && !cleanPreview
  const gridMode = pane.gridMode ?? (showGrid ? 'infinite' : 'hidden')
  const displayedGrid = gridAvailable ? gridMode : 'hidden'
  const gridVisible = displayedGrid !== 'hidden'
  // A shared clustered surface warms one camera configuration at a time.
  // Other panes draw synchronously so mixed projections cannot restart it.
  const allowClustered = (workspace === 'render' || cleanPreview) && controls.active && controls.visible
  // Context attributes are fixed at creation. A settings edit must never
  // reset GPU resources while another pane is drawing.
  const [graphics] = useState(() => desktop ? readViewportGraphics() : undefined)
  const viewportGraphics = workspace === 'simulation' || workspace === 'export' ? undefined : graphics
  const vertexGizmo = useMemo(() => {
    if (!editSelection || editSelection.mode === 'object' || !editSelection.ids.length) return undefined
    const object = sourceData.modeling?.objects.find(value => value.id === editSelection.objectId)
    if (!object) return undefined
    try {
      const mesh = objectMeshSnapshot(object), ids = polySelectionVertexIds(mesh, editSelection)
      if (!ids.length) return undefined
      const selected = new Set(ids), center = new Vector3()
      for (const vertex of mesh.vertices) if (selected.has(vertex.id)) center.add(new Vector3(vertex.position.x, vertex.position.y, vertex.position.z))
      return { ids, mesh, center: center.divideScalar(ids.length) }
    } catch { return undefined }
  }, [sourceData.modeling, editSelection])
  const vertexGizmoIds = vertexGizmo?.ids
  const vertexSoftWeights = useMemo(() => vertexGizmo && softSelection && polySoftWeights(vertexGizmo.mesh, vertexGizmo.ids, softSelection),
    [vertexGizmo, softSelection])
  const ownerWindow = usePanelOwnerDocument()?.defaultView
  const meshDrag = useModelMeshGesture(meshInteraction, controls.active && controls.visible && workspace === 'modeling' && tool === 'select' && !cleanPreview, editSelection)
  const meshInteractionRef = useRef(meshInteraction), edgeWheel = useRef(0)
  meshInteractionRef.current = meshInteraction
  const view: ModelInspection = { nativeRigObjectId: nativeRig?.objectId, importedRig: nativeRig?.imported, vertexGizmoIds, transformSpace, camera: viewedCamera, selection, selections, isolated, gridMode: displayedGrid, grid: gridStep ? { ...measurement, gridBaseMeters: gridStep } : measurement, clipNear, clipFar,
    outputAspect, viewedSceneObjectId: previewSource?.id, rigPreview }
  const creation = useModelCreation(model, resource, lookup, view, size.width, size.height, !sourceDisabled && controls.active && controls.visible && workspace === 'modeling' && !editSelection, `${index}:${workspace}:${model.timeline?.id}:${model.playback.currentTimeMs}:${size.width}:${size.height}:${JSON.stringify(viewedCamera)}`, snapSettings, onCreated, onCreationActive)
  const data = creation.preview ?? sourceData
  const uvGestureFrame = { selection: uvSelection, data, resource, sourceDisabled, isolated,
    width: size.width, height: size.height, clipNear, clipFar }
  const currentUvGesture = useRef(uvGestureFrame)
  currentUvGesture.current = uvGestureFrame
  const weightTool = controls.active && controls.visible && tool === 'select' && !sourceDisabled ? weightPaint : undefined
  const [skinPoints, setSkinPoints] = useState<readonly SkinScreenVertex[]>([])
  const weightStroke = useModelWeightPaint(weightTool, skinPoints, size.width, size.height, viewedCamera, data)
  // Draw Span transfers keyboard and pointer ownership to the active
  // viewport, including when the tool form is in its own native window.
  useEffect(() => {
    if (!line.armed || !controls.active || !controls.visible) return
    host.current?.ownerDocument.defaultView?.focus()
    host.current?.focus({ preventScroll: true })
  }, [line.armed, controls.active, controls.visible])
  /** Mark grid acquisition in scene-local coordinates on the work plane. */
  const hoverGrid = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!cursorPreferences.snapMarks || !modelingContext || !gridStep || event.buttons || sourceDisabled) { setGridCursor(undefined); return }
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
    setGridCursor(screen && (creation.kind || Math.hypot(screen.x - x, screen.y - y) <= (snapSettings.radiusPx ?? modelSnapRange.radiusPx.fallback)) ? screen : undefined)
  }
  const textureFaceTool = controls.visible && tool === 'select' && !sourceDisabled ? textureFacePick : undefined
  const surfaceTool = controls.visible && tool === 'select' && !sourceDisabled && resource?.inspector?.captureTextureSurface ? surfacePaint : undefined
  const surfaceStroke = useModelSurfacePaint(surfaceTool, size.width, size.height, viewedCamera, (target, w, h, bounds) =>
    resource?.inspector?.captureTextureSurface?.(data, target, w, h, bounds, view, lookup))

  useEffect(() => {
    if (!pane.sourceId || previewSource) return
    setSourceRemoved(!uvWorkspace)
    changePane.current({ sourceId: undefined, pointDirection: undefined, camera: modelViewPreset(pane.camera, 'perspective'), preset: 'perspective' })
  }, [pane.sourceId, pane.camera, previewSource, uvWorkspace])
  useEffect(() => {
    if (controls.active && controls.visible) return
    gesture.current?.cancel(); nativeGesture.current = null; setMenu(null); setQuickMenu(undefined)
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
    const start = (event: Event) => {
      event.preventDefault()
      if (!resource || rigThumbnail) return
      nativeGesture.current = { start: currentCamera.current }; host.current?.focus({ preventScroll: true })
    }
    const change = (event: Event) => {
      const state = nativeGesture.current, value = event as Event & { scale?: number; rotation?: number }
      if (!state) return
      event.preventDefault()
      emitCamera(rollCamera(zoomCamera(state.start, value.scale ?? 1), value.rotation ?? 0))
    }
    const end = (event: Event) => { if (nativeGesture.current) event.preventDefault(); nativeGesture.current = null }
    const wheel = (event: WheelEvent) => {
      event.preventDefault()
      if (!resource || rigThumbnail || nativeGesture.current) return
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? size.height : 1
      const mesh = meshInteractionRef.current
      if (controls.active && event.deltaY && matchesMeshGesture(shortcutRegistry.getById('model3d.mesh.edgeWheel'), 'scroll', event)
        && (mesh?.active === 'connect-edges' || mesh?.active === 'chamfer-edges' || mesh?.active === 'fillet-edges')) {
        edgeWheel.current += event.deltaY * unit
        if (Math.abs(edgeWheel.current) >= 30) {
          mesh.adjustEdge(-Math.sign(edgeWheel.current), measurement.gridBaseMeters / 10)
          edgeWheel.current = 0
        }
        return
      }
      edgeWheel.current = 0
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
  }, [resource, size.height, controls.active, measurement.gridBaseMeters, rigThumbnail])
  useEffect(() => allowClustered ? resource?.subscribeRealtime?.(() => setRenderRevision(value => value + 1)) : undefined, [resource, allowClustered])
  useEffect(() => {
    const element = canvas.current, ctx = element?.getContext('2d')
    if (!controls.visible || !element || !ctx || !resource) return
    const ratio = Math.min(devicePixelRatio || 1, 2048 / Math.max(size.width, size.height))
    element.width = Math.ceil(size.width * ratio); element.height = Math.ceil(size.height * ratio)
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0); ctx.clearRect(0, 0, size.width, size.height)
    try {
      const outer = overscanCanvas.current
      const outerContext = outer?.getContext('2d')
      if (overscan && outer && outerContext) {
        // Preserve the original picking canvas and draw the scene once. Both
        // presentations use the same pixels in the center of the wider view.
        const { width, height } = areaSize
        const scale = Math.min(ratio, 2048 / Math.max(width, height))
        outer.width = Math.ceil(width * scale); outer.height = Math.ceil(height * scale)
        outerContext.setTransform(scale, 0, 0, scale, 0, 0)
        resource.draw(outerContext, data, width, height, lookup,
          { ...view, camera: viewportOverscanCamera(viewedCamera, size.height, height), display, uvTexturePreview: uvChecker, viewportGraphics }, allowClustered)
        ctx.drawImage(outer, (width - size.width) / 2 * scale, (height - size.height) / 2 * scale,
          size.width * scale, size.height * scale, 0, 0, size.width, size.height)
      } else resource.draw(ctx, data, size.width, size.height, lookup, { ...view, display, uvTexturePreview: uvChecker, viewportGraphics }, allowClustered)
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
  }, [resource, data, size.width, size.height, overscan, areaSize, viewedCamera, selection, selections, isolated, lookup, transformSpace, displayedGrid, gridStep, clipNear, clipFar, outputAspect, previewSource?.id, viewportGraphics,
    inspectionTask, emitterSources, rigInstanceId, rigPreview, nativeRig?.objectId, nativeRig?.imported?.source, nativeRig?.imported?.rest, nativeRig?.imported?.target.meshId, weightTool?.objectId, editSelection?.objectId, editSelection?.mode, editSelection?.xray, editSelection?.ignoreBackfacing, vertexGizmoIds, uvSelection, uvChecker, renderRevision, controls.visible, allowClustered, display])
  /** Fit the scene or captured selection in this pane without changing source. */
  const frame = (targets = selections) => {
    try { const result = resource?.inspector?.frame(data, { ...view, selection: targets[0], selections: targets }, lookup)
      if (!result) return false
      // The world-bounds fit assumes a square viewport. Compensate for a
      // narrow pane when framing an aim guide or a UV inspection mesh.
      const fitAspect = uvWorkspace || rigView || targets[0]?.instanceId === SCENE_OBJECT_SELECTION_INSTANCE
      const bounds = fitAspect ? area.current?.getBoundingClientRect() : undefined
      const fit = bounds?.width && bounds.height ? viewportFrameSize(bounds.width, bounds.height, displayedFrame, outputAspect) : size
      const padding = fitAspect ? Math.max(1, fit.height / fit.width) : 1
      emitCamera({ ...viewedCamera, targetX: result.target.x, targetY: result.target.y, targetZ: result.target.z,
        distance: result.distance * padding, orthoHeight: result.orthoHeight * padding }, pane.preset)
      return true
    }
    catch (failure) { setError(String(failure)) }
    return false
  }
  // Retry until bounds are ready. The main view follows a newly selected
  // target, while auxiliary Rig cameras retain their first or saved framing.
  useEffect(() => {
    if (!inspectionFocusKey || !inspectTarget) { framedInspectionTarget.current = undefined; return }
    if ((rigThumbnail && pane.rigFramed) || framedInspectionTarget.current === inspectionFocusKey || !controls.visible || pane.sourceId) return
    if (!frame(rigView && isolated?.length ? isolated : [inspectTarget])) return
    framedInspectionTarget.current = inspectionFocusKey
  })
  // The new camera can be at the inspection eye and a new light can start
  // outside a narrow pane. Frame once, keeping authored views and placement.
  useEffect(() => {
    if (!sceneFrameRequest || !selection || !selectedSceneObject
      || sceneFrameRequest.id !== selectedSceneObject.id || !controls.active || !controls.visible) return
    if (previewSource) { sceneFrameRequest.complete(); return }
    const inset = Math.min(82, size.width / 4, size.height / 4)
    const fields: readonly ModelScenePivot[] = hasSceneTarget ? ['position', 'target'] : ['position']
    const fits = fields.every(field => {
      const p = projectScenePoint(pointFrame?.world ?? modelScenePivot(selectedSceneObject, field), viewedCamera, size.width, size.height, clipNear, clipFar)
      return !!p && p.x >= inset && p.x <= size.width - inset && p.y >= inset && p.y <= size.height - inset
    })
    if (fits || frame([selection])) sceneFrameRequest.complete()
  })
  const preset = (name: ModelViewPreset) => emitCamera(modelViewPreset(pane.camera, name), name)
  /** Bind context actions to the pane and the object under the pointer, even
   * when React has yet to commit the new scene selection. */
  const contextActions = (target?: ModelSelection): ModelViewportContextActions => ({
    view: modelViewportViewMenu(preset, () => frame(target && !selections.some(item => modelSelectionKey(item) === modelSelectionKey(target)) ? [target] : selections)),
    openArray: modelingContext?.onArray && !editSelection ? openArray : undefined,
    openMirror: modelingContext?.onMirror && !editSelection ? openMirror : undefined,
  })
  /** Open the existing pane-local Array owner for either entry point. */
  function openArray(next: ModelArrayTool) {
    if (sourceDisabled || model.editor.isTransactionActive()) return
    model.playback.handlePause()
    creation.cancel()
    setMenu(null)
    onOpenObjectTool(next)
  }

  useEffect(() => {
    if (!duplicationRequest || !controls.active || !controls.visible || !toolsHost || !modelingContext) return
    const { kind } = duplicationRequest
    const unavailable = editSelection || (kind === 'mirror' ? modelingContext.mirrorReason : modelingContext.arrayReason)
    if (cleanPreview && !draftDisabled && !unavailable) {
      onPaneChange({ display: 'material' })
      return
    }
    duplicationRequest.consume()
    if (!unavailable) kind === 'mirror' ? openMirror() : openArray(kind)
  }, [duplicationRequest, controls.active, controls.visible, toolsHost, modelingContext, cleanPreview, draftDisabled, editSelection, onPaneChange])

  /** Close preview/line capture together and return to the viewport shortcuts. */
  const closeArray = () => {
    line.cancel()
    closeObjectTool()
    host.current?.focus({ preventScroll: true })
  }
  /** Mirror owns its preview while the toolbar or context menu stays visible. */
  function openMirror() {
    if (sourceDisabled || model.editor.isTransactionActive()) return
    model.playback.handlePause()
    creation.cancel()
    line.cancel()
    setMenu(null)
    onOpenObjectTool('mirror')
  }

  /** Release the transient wire guide and give focus back to the pane. */
  const closeMirror = () => {
    closeObjectTool()
    host.current?.focus({ preventScroll: true })
  }
  const updateSnap = (snap: ModelSnapSettings) => onPaneChange({ snap })
  useLayoutEffect(() => {
    if (previousSnap.current === snapSettings) return
    previousSnap.current = snapSettings
    creation.cancel(false); gesture.current?.cancel(); line.cancel(); setSnapHit(undefined)
  })
  const objectTools: MenuActionItem[] = modelingContext ? [
    { ...editorMenuAction('Clone', () => modelingContext.onDuplicate?.(), sourceDisabled || !!editSelection || !!modelingContext.duplicateReason),
      shortcut: '⌘D', disabledReason: modelingContext.duplicateReason },
    { ...editorMenuAction('Clone options…', () => modelingContext.onCloneOptions?.(), sourceDisabled || !!editSelection || !!modelingContext.duplicateReason),
      shortcut: '⇧⌘D', disabledReason: modelingContext.duplicateReason },
    { ...editorMenuAction('Reference Clone', () => modelingContext.onReferenceClone?.(), sourceDisabled || !!editSelection || !!modelingContext.referenceCloneReason),
      disabledReason: modelingContext.referenceCloneReason },
    { ...editorMenuAction('Line Clone…', () => openArray('line'), sourceDisabled || !!editSelection || !!modelingContext.arrayReason),
      disabledReason: modelingContext.arrayReason },
    { ...editorMenuAction('Array…', () => openArray('array'), sourceDisabled || !!editSelection || !!modelingContext.arrayReason),
      shortcut: '⇧⌘A', disabledReason: modelingContext.arrayReason },
    { ...editorMenuAction('Mirror…', openMirror, sourceDisabled || !!editSelection || !!modelingContext.mirrorReason || !modelingContext.onMirror),
      disabledReason: modelingContext.mirrorReason },
  ] : []
  const modelingTools: ToolbarMenuSection[] = modelingContext ? [
    { label: '3D Objects', items: objectTools },
    { label: 'Snapping', items: [
      editorMenuAction(snapSettings.enabled ? 'Disable 3D Snap' : 'Enable 3D Snap', () => updateSnap({ ...snapSettings, enabled: !snapSettings.enabled }), sourceDisabled),
      editorMenuAction('3D Snap Settings…', onOpenSnap, sourceDisabled),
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
  /** Toggle a camera mode off to restore the last available editing tool. */
  const chooseTool = (next: ModelViewportTool) => {
    if (!tools.some(item => item.id === next)) return
    creation.cancel(); gesture.current?.cancel(); gesture.current = null
    if (isModelNavigationTool(next)) {
      if (!isModelNavigationTool(tool)) editingTool.current = tool
      if (next === tool) next = tools.some(item => item.id === editingTool.current) ? editingTool.current : 'select'
    }
    setTool(next)
    host.current?.focus({ preventScroll: true })
  }
  /** Apply the grid shortcut once to this pane's display preference. */
  const handleGridKey = (event: KeyboardEvent): boolean => {
    if (!gridAvailable || shortcutRegistry.resolve(event.nativeEvent, 'model3d') !== 'model3d.nav.cycleGrid') return false
    event.preventDefault(); event.stopPropagation()
    if (!event.repeat) onPaneChange({ gridMode: nextModelGridMode(gridMode) })
    return true
  }
  const canMoveRigJoint = index === 0 && !!manualRig?.activeId && !manualRig.blocked && !manualRig.drawing
    && !manualRig.linking && !sourceDisabled
  useSyncExternalStore(shortcutRegistry.subscribe, shortcutRegistry.bindingVersion, () => 0)
  /** Run viewport shortcuts from the canvas, view cube or toolbar. Holding
   * Z permits the more specific Shift drag regardless of key-down order. */
  const handleViewKey = (event: KeyboardEvent): boolean => {
    if (event.defaultPrevented || creation.kind || menu) return false
    const binding = shortcutRegistry.resolve(event.nativeEvent, 'model3d')
    if (!uvWorkspace && (binding === 'model3d.nav.sceneCameras' || binding === 'model3d.nav.createCamera')) {
      if (editSelection?.mode === 'edge' && modelingContext && shortcutRegistry.resolve(event.nativeEvent, 'model3dEdge') === 'model3d.mesh.connect') return false
      if ((event.target as Element).closest('input, select, textarea, [contenteditable=true]')) return false
      event.preventDefault(); event.stopPropagation()
      if (event.repeat || gesture.current || line.armed || emitterPick || uvPicking) return true
      if (binding === 'model3d.nav.createCamera') {
        if (sceneObjectsAvailable) addCameraFromView()
      } else if (selectedSceneObject?.kind === 'camera') chooseViewportCamera(selectedSceneObject.id)
      else setMenu('cameras')
      return true
    }
    if (handleGridKey(event)) return true
    if (canMoveRigJoint && binding === 'model3d.tool.move') {
      event.preventDefault(); event.stopPropagation()
      if (!event.repeat) manualRig.setMove()
      return true
    }
    if (binding === 'model3d.nav.safeFrame') {
      event.preventDefault(); event.stopPropagation()
      if (!event.repeat) setSafeFrame(value => !value)
      return true
    }
    if (event.altKey || event.ctrlKey || event.metaKey) return false
    const action = modelViewPresetForKey(event.key)
    if (!action || event.shiftKey && action !== 'frame') return false
    event.preventDefault(); event.stopPropagation()
    if (action === 'frame') zHeld.current = true
    if (!event.repeat) {
      if (event.shiftKey) chooseTool('dolly')
      else if (action === 'frame') frame()
      else preset(action)
    }
    return true
  }
  /** Route the menu and keyboard command through the current viewport selection owner. */
  const selectAllInViewport = () => {
    if (uvSelection?.picking) { uvSelection.onPick(uvComponentIds(uvSelection.topology, uvSelection.mode), 'replace'); return }
    if (uvPreview || uvWorkspace) return
    if (editSelection) onSelectAllComponents()
    else onSelectAll()
  }
  const areaSelectionActions = [
    ...([['box', 'Rectangular Selection'], ['circle', 'Circular Selection'], ['lasso', 'Lasso Selection']] as const).map(([style, label]) => ({
      ...editorMenuAction(label, () => { chooseTool('select'); setSelectionStyle(style) }), current: selectionStyle === style,
    })),
    ...([['inside', 'Window Selection'], ['touching', 'Crossing Selection']] as const).map(([mode, label]) => ({
      ...editorMenuAction(label, () => { chooseTool('select'); setContainment(mode) }), current: containment === mode,
    })),
  ]
  const modelingSelectionSection: ToolbarMenuSection = { label: 'Selection', items: [
    { ...editorMenuAction('Select All', selectAllInViewport, sourceDisabled), shortcut: 'Ctrl/⌘ A' },
    editorMenuAction('Select None', () => {
      if (editSelection && editSelection.mode !== 'object') onEditPick?.([], 'replace')
      else onSelect(undefined)
    }, sourceDisabled),
    ...(!editSelection ? areaSelectionActions : []),
  ] }
  const transformTool: ModelTransformTool | null = uvGizmo ? null
    : vertexGizmoIds?.length || tool === 'select' ? 'move' : isModelNavigationTool(tool) ? null : tool
  const editableSceneObject = (!localPoint || pointFrame?.editable) && !inspectionTask && !sourceDisabled && selectedSceneObject
    && selectedSceneObject.visible !== false && !selectedSceneObject.frozen && selectedSceneObject.id !== previewSource?.id
    && (!isolated || isolated.some(item => item.instanceId === SCENE_OBJECT_SELECTION_INSTANCE && item.nodeId === selectedSceneObject.id))
    ? selectedSceneObject : undefined
  const scenePivotProjection = (field: ModelScenePivot) => {
    if (!editableSceneObject || uvGizmo || field === 'target' && !hasSceneTarget) return
    return projectScenePoint(pointFrame?.world ?? modelScenePivot(editableSceneObject, field), viewedCamera, size.width, size.height, clipNear, clipFar)
  }
  const projectedBody = scenePivotProjection('position'), projectedTarget = scenePivotProjection('target')
  const projectedPivot = targetSelected ? projectedTarget : projectedBody
  const activeGizmo = selectedSceneObject
    ? projectedPivot && scenePointGizmo(projectedPivot, viewedCamera, size.width, size.height) : gizmo
  const assembly = selection?.nodeId === MODEL_INSTANCE_NODE_ID
  const uniformScale = assembly || selection?.instanceId === PRIMITIVE_SELECTION_INSTANCE || selection?.instanceId === SHAPE_SELECTION_INSTANCE
  const transformInventory = resource?.isExplicitEmptyScene ? undefined : resource?.inventory
  const canTransform = !sourceDisabled && !!transformTool
    && (!!data.content || !!transformInventory || selection?.instanceId === SCENE_OBJECT_SELECTION_INSTANCE)
  /** Commit one gesture's XYZ deltas as positions on the selected vertices
   * or as native object translation. Both paths use the same draft history. */
  const translate = (source: Model3DData, target: ModelSelection, offsets: Partial<Record<ModelAxis, number>>, operationId: string, projection = gizmo) => {
    const basis = projection?.sourceAxes ?? modelSceneBasis
    if (vertexGizmo) {
      const values = { ...offsets }
      if (gridStep) for (const axis of modelAxes) {
        const value = values[axis] ?? 0, direction = basis[axis], { center } = vertexGizmo
        const start = center.x * direction.x + center.y * direction.y + center.z * direction.z
        if (Math.abs(value) > 1e-9) values[axis] = snapIncrement(start + value, gridStep) - start
      }
      const { ids, offsets: weighted } = weightedPolyOffsets(vertexGizmo.ids, vertexSoftWeights, modelGizmoOffset(values, basis))
      if (!weighted.some(value => Math.hypot(value.x, value.y, value.z) > 1e-9)) return source
      return appendPolyEdit(source, target.nodeId, { kind: 'move-vertices', mode: 'vertex',
        selectionIds: ids, parameters: { offsets: weighted } }, operationId)
    }
    if (targetSelected && target.instanceId === SCENE_OBJECT_SELECTION_INSTANCE) return updateSceneObject(source, target.nodeId, object => {
      const from = modelScenePivot(object, 'target')
      const component = (axis: ModelAxis) => Math.max(-1e6, Math.min(1e6, from[axis] + (offsets[axis] ?? 0)))
      return moveModelScenePivot(object, 'target', { x: component('x'), y: component('y'), z: component('z') })
    })
    const worldOffset = modelGizmoOffset(offsets, basis)
    const offset = pointInFrame(worldOffset, pointFrame?.parentToWorld, true, true)
    return Math.hypot(offset.x, offset.y, offset.z) > 1e-9 ? transformSelection(source, target, 'move', 'x', 1, transformInventory, { direction: offset }) : source
  }
  /** Bake the weighted component gesture into the existing logical vertex offset operation. */
  const editComponents = (source: Model3DData, target: ModelSelection, kind: ModelTransformTool, axis: ModelAxis,
    delta: number, operationId: string, projection = gizmo) => {
    if (!vertexGizmo) return source
    if (kind === 'move') return translate(source, target, { [axis]: delta }, operationId, projection)
    const direction = (kind === 'rotate' ? projection?.rotationAxes?.[axis] : projection?.sourceAxes?.[axis]) ?? modelSceneBasis[axis]
    const { ids, offsets } = transformPolyOffsets(vertexGizmo.mesh, vertexGizmo.ids, vertexSoftWeights, kind,
      vertexGizmo.center, direction, delta)
    if (!offsets.some(value => Math.hypot(value.x, value.y, value.z) > 1e-9)) return source
    return appendPolyEdit(source, target.nodeId, { kind: 'move-vertices', mode: 'vertex', selectionIds: ids, parameters: { offsets } }, operationId)
  }
  const nudge = (axis: ModelAxis, event: KeyboardEvent<HTMLButtonElement>) => {
    if (!transformTool || !selection || !canTransform || model.editor.isTransactionActive()) return
    const direction = event.key === 'ArrowUp' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowDown' || event.key === 'ArrowLeft' ? -1 : 0
    if (!direction) return
    event.preventDefault(); event.stopPropagation()
    const delta = transformTool === 'move' ? direction * .1 : transformTool === 'rotate' ? direction * 15 : direction > 0 ? 1.05 : 1 / 1.05
    try {
      const direction = gizmo?.sourceAxes?.[axis]
      const target = modelGizmoSource(gizmo, transformTool, axis)
      const resolve = prepareModelSnapEdit(data, selection, transformTool, axis, snapSettings, resource?.inspector, view, size.width, size.height, lookup, setSnapHit, direction)
      const next = targetSelected || pointFrame ? translate(data, selection, { [axis]: resolve(delta) }, `move_${crypto.randomUUID().replaceAll('-', '')}`, activeGizmo)
        : vertexGizmoIds ? editComponents(data, selection, transformTool, axis, transformTool === 'move' ? delta : resolve(delta), `move_${crypto.randomUUID().replaceAll('-', '')}`)
        : transformSelection(data, selection, transformTool, target.axis, resolve(delta), transformInventory, target.basis)
      model.playback.handlePause(); model.updateLayer({ ...model.previewLayer, model3d: next }); setError(null)
    }
    catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Capture a viewport drag outside source history. A click can retain the
   * existing pick action. Cancelling actual camera movement restores the pane
   * including its prior view source and orientation preset. */
  const beginViewportPointer = (event: ReactPointerEvent<Element>, mode: CameraGestureMode | null,
    click?: (sample: PointerGestureSample) => void) => {
    if (gesture.current) return
    const { clientX, clientY, pointerId, currentTarget, button } = event
    const original = currentCamera.current
    event.preventDefault(); host.current?.focus({ preventScroll: true })
    let moved = false
    const move = (sample: PointerGestureSample) => {
      const dx = sample.clientX - clientX, dy = sample.clientY - clientY
      if (!moved && Math.hypot(dx, dy) < 3) return
      moved = true
      if (mode) emitCamera(cameraForGesture(original, dx, dy, mode))
    }
    gesture.current = new PointerGestureSession({
      eventTarget: ownerWindow ?? window, move,
      up: sample => { move(sample); if (!moved) click?.(sample); gesture.current = null },
      cancel: () => {
        if (moved && mode) { currentCamera.current = original; changePane.current(pane) }
        gesture.current = null
      },
      error: failure => setError(String(failure)), diagnostics: { owner: 'model3d.inspection' },
    }, { pointerId, currentTarget, button })
  }
  /** Keep navigation chords available while manipulating a camera or light. */
  const editNavigation = (event: ReactPointerEvent<Element>) => modelPrimaryNavigation(event, tool, zHeld.current)
    ?? (selectedSceneObject && !event.button && (event.altKey || event.ctrlKey)
      ? inspectionPointerMode(event.button, event.shiftKey, event.altKey, event.ctrlKey) : null)
  /** Borrow the shared draft transaction for either a gizmo or an aim-point
   * drag. Other panes can inspect the same draft while the pointer owns it. */
  const beginEdit = (event: ReactPointerEvent<Element>, edit: ModelViewportEdit | ModelViewportCommandDrag, clear: () => void, owner: string) => {
    const navigation = typeof edit === 'function' ? editNavigation(event) : undefined
    if (navigation) { event.stopPropagation(); beginViewportPointer(event, navigation); return }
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
    if (beginMeshComponentDrag(event)) return
    if (!selection || !transformTool || !canTransform) return
    try {
      const direction = projected.sourceAxes?.[axis]
      const resolve = prepareModelSnapEdit(data, selection, transformTool, axis, snapSettings, resource?.inspector, view, size.width, size.height, lookup, setSnapHit, direction)
      const copyMode = event.button === 0 && event.shiftKey && !zHeld.current && !editSelection && transformTool === 'move'
        && modelingContext && uniformScale
        ? event.metaKey ? 'reference' : 'copy' : undefined
      if (copyMode && modelingContext) {
        const reason = copyMode === 'reference' ? modelingContext.referenceCloneReason : modelingContext.duplicateReason
        if (reason) { event.preventDefault(); event.stopPropagation(); setError(reason); return }
        const basis = model.editor.getCommittedScene()
        const copy = assembly ? prepareInstanceCopy(basis,basis.layers[0].id,selection.instanceId,transformInventory)
          : prepareModelObjectCopy(basis, basis.layers[0].id, [selection.nodeId], copyMode)
        let step:ReturnType<typeof modelGizmoOffset>
        beginEdit(event, {
          prepare(dx, dy) {
            const offset = resolve(gizmoAxisDelta('move', axis, projected, dx, dy))
            step=modelGizmoOffset({ [axis]: offset }, projected.sourceAxes)
            return Math.abs(offset) > 1e-9 ? copy.command(step) : undefined
          },
          onCommit: () => {
            const id=copy.result.createdObjectIds[0]
            modelingContext.onCopyDrag?.(step,copyMode)
            onCreated(assembly ? {instanceId:id,nodeId:MODEL_INSTANCE_NODE_ID} : {instanceId:selection.instanceId,nodeId:id})
          },
        }, () => { setActiveAxis(null); setSnapHit(undefined) }, 'model3d.gizmo-copy')
        if (event.defaultPrevented) { setActiveAxis(axis); setHoveredAxis(axis) }
        return
      }
      const id = `move_${crypto.randomUUID().replaceAll('-', '')}`
      const edit = vertexGizmoIds || targetSelected || pointFrame ? (source: Model3DData, dx: number, dy: number) => {
        const delta = gizmoAxisDelta(transformTool, axis, projected, dx, dy)
        return targetSelected || pointFrame ? translate(source, selection, { [axis]: resolve(delta) }, id, projected) : editComponents(source, selection, transformTool, axis, transformTool === 'move' ? delta : resolve(delta), id, projected)
      } : modelGizmoEdit(selection, transformTool, axis, projected, resolve, transformInventory)
      beginEdit(event, edit, () => { setActiveAxis(null); setSnapHit(undefined) }, 'model3d.gizmo')
      if (event.defaultPrevented) { setActiveAxis(axis); setHoveredAxis(axis) }
    } catch (failure) { setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Borrow the same transaction for a constrained two-axis drag. */
  const beginPlane = (plane: ModelMovePlane, event: ReactPointerEvent<Element>) => {
    if (beginMeshComponentDrag(event)) return
    if (!activeGizmo || !selection || !canTransform || transformTool !== 'move') return
    try {
      const [a, b] = modelMovePlanes[plane]
      const planeSnap = { ...snapSettings, sceneOrigin: false, origins: false, vertices: false, midpoints: false }
      const snapA = prepareModelSnapEdit(data, selection, 'move', a, planeSnap, resource?.inspector, view, size.width, size.height, lookup, setSnapHit, activeGizmo.sourceAxes?.[a])
      const snapB = prepareModelSnapEdit(data, selection, 'move', b, planeSnap, resource?.inspector, view, size.width, size.height, lookup, setSnapHit, activeGizmo.sourceAxes?.[b])
      const id = `move_${crypto.randomUUID().replaceAll('-', '')}`
      beginEdit(event, (source, dx, dy) => {
        const [da, db] = modelMovePlaneDelta(activeGizmo, plane, dx, dy)
        return translate(source, selection, { [a]: vertexGizmoIds ? da : snapA(da), [b]: vertexGizmoIds ? db : snapB(db) }, id)
      }, () => setSnapHit(undefined), 'model3d.movePlane')
    } catch (failure) { setError(String(failure)) }
  }
  /** Select the shared scene pivot without changing authored source or Undo history. */
  const chooseScenePivot = (field: ModelScenePivot) => {
    if (!editableSceneObject || model.editor.isTransactionActive()) return
    onScenePivotSelect?.(field)
    if (field === 'target' || targetSelected) chooseTool('move')
  }
  /** Keep the freehand grab at the depth of its true scene point. Axis and
   * plane handles above still constrain motion in world metres. */
  const scenePointHandle = (field: ModelScenePivot, point: typeof projectedPivot) => {
    if (!editableSceneObject || !point) return
    const edit: ModelViewportEdit = (source, dx, dy) => updateSceneObject(source, editableSceneObject.id, object =>
      moveModelScenePivot(object, field, pointInFrame(moveScenePointInView(pointFrame?.world ?? modelScenePivot(object, field),
        point, dx, dy), pointFrame?.parentToWorld, true)))
    return { field, point, edit, active: field === 'target' ? targetSelected : !targetSelected }
  }
  const bodyHandle = scenePointHandle('position', projectedBody), targetHandle = scenePointHandle('target', projectedTarget)
  const targetMarkerOffset = projectedBody && projectedTarget && Math.hypot(projectedBody.x - projectedTarget.x, projectedBody.y - projectedTarget.y) < 24
    ? projectedTarget.x > size.width - 30 ? -28 : 28 : 0
  /** Capture the point pressed by the user before shared selection changes.
   * The very first drag uses that point, including Target → Body in one gesture. */
  const beginScenePoint = (event: ReactPointerEvent<Element>, handle: NonNullable<typeof bodyHandle>) => {
    const navigation = editNavigation(event)
    if (navigation) { event.stopPropagation(); beginViewportPointer(event, navigation); return }
    if (event.button || gesture.current || !editableSceneObject || model.editor.isTransactionActive()) return
    chooseScenePivot(handle.field)
    if (handle.field === 'target' || transformTool === 'move')
      beginEdit(event, handle.edit, () => {}, `model3d.${editableSceneObject.kind}-${handle.field}`)
  }
  /** Finish one source command through either the pane trigger or the
   * desktop Create menu. A failure leaves its controls available for retry. */
  const addObject = (action: () => void) => {
    try { action(); setMenu(null); setQuickMenu(undefined); setError(null); host.current?.focus({ preventScroll: true }) }
    catch (failure) { setError(String(failure)) }
  }
  const primitivesAvailable = canAddPrimitive && workspace === 'modeling' && !editSelection && !sourceDisabled
  const sceneObjectsAvailable = canAddSceneObject && !sourceDisabled
  const addLight = (kind: ModelLightType) => addObject(() => {
    creation.cancel()
    onAddLight(kind, viewedCamera)
  })
  const createSections: ToolbarMenuSection[] = desktop ? [
    ...modelCreationGroups.map(({ label, kinds }) => ({ label, items: kinds.map(kind =>
      editorMenuAction(kind[0].toUpperCase() + kind.slice(1), () => addObject(() => creation.arm(kind)), !primitivesAvailable)) })),
    { label: 'Cameras', items: (['perspective', 'orthographic'] as const).map(projection =>
      editorMenuAction(projection === 'perspective' ? 'Perspective Camera' : 'Orthographic Camera',
        () => addObject(() => { creation.cancel(); onAddCamera(projection, viewedCamera) }), !sceneObjectsAvailable)) },
    { label: 'Lights', items: MODEL_LIGHT_TYPES.map(kind =>
      editorMenuAction(`${kind[0].toUpperCase() + kind.slice(1)} Light`,
        () => addLight(kind), !sceneObjectsAvailable)) },
  ] : []
  const addMenu = (inQuickMenu = false) => <ModelAddMenu inQuickMenu={inQuickMenu} assets={addAssets} candidate={candidate} onCandidate={onCandidate}
    canAddPrimitive={primitivesAvailable} canAddModel={canAddModel && !sourceDisabled} canAddSceneObject={sceneObjectsAvailable}
    onAddPrimitive={kind => addObject(() => creation.arm(kind))} onAddModel={id => addObject(() => { creation.cancel(); onAddModel(id) })}
    onAddCamera={projection => addObject(() => { creation.cancel(); onAddCamera(projection, viewedCamera) })} onAddLight={addLight} />
  /** Switch the pane display without writing scene source or pushing Undo. */
  const chooseDisplay = (next: ModelViewportDisplay) => {
    if (next === 'realtime') { creation.cancel(); gesture.current?.cancel(); line.cancel() }
    onPaneChange({ display: next })
  }
  const safeFrameShortcut = shortcutRegistry.displayString('model3d.nav.safeFrame')
  const cameraShortcut = shortcutRegistry.displayString('model3d.nav.sceneCameras', true)
  const createCameraShortcut = shortcutRegistry.displayString('model3d.nav.createCamera', true)
  const settingsPanel = (embedded = false) => <ModelViewportSettings settings={measurement} effective={effective} embedded={embedded} gridMode={gridMode} gridAvailable={gridAvailable}
    gridShortcut={shortcutRegistry.displayString('model3d.nav.cycleGrid')} onGridMode={value => onPaneChange({ gridMode: value })}
    onChange={onMeasurementChange} disabled={sourceDisabled || !resource?.inventory}
    pane={pane} sources={sources.filter(o => o.kind !== 'point')} onView={chooseView} layout={controls.layout} onLayout={controls.layoutLocked ? undefined : controls.onLayout}
    onToolbar={toolbar => onPaneChange({ toolbar })} onPointDirection={pointDirection => onPaneChange({ pointDirection })}
    safeArea={safeArea} onSafeArea={setSafeArea} safeFrame={safeFrame} safeFrameShortcut={safeFrameShortcut} onSafeFrame={setSafeFrame}
    clipNear={clipNear} clipFar={clipFar} authoredClipping={!!sourceClipping} onClipNear={setClipNear} onClipFar={setClipFar}
    frame={displayedFrame} onFrame={value => { setSafeFrame(false); setFrameShape(value) }}
    onUseView={() => onUseView(viewedCamera)} onFrameSelection={frame}
    onSceneCameras={uvWorkspace ? undefined : () => setMenu('cameras')} cameraShortcut={cameraShortcut} onDisplay={chooseDisplay} onProjection={preset}
    onOpenSettings={openSettings && desktop ? () => {
      host.current?.focus({ preventScroll: true }); setMenu(null); openSettings('viewport')
    } : undefined}
    onReset={field => onPaneChange(field === 'projection' ? { projection: undefined, preset: undefined } : { [field]: undefined })} />

  const cameras = sources.filter(source => source.kind === 'camera')
  const outputCameras = workspace === 'render' ? cameras.filter(camera => camera.id === renderCameraId) : cameras
  const motionOverlayView = { camera: viewedCamera, width: size.width, height: size.height, near: clipNear, far: clipFar }
  const addCameraFromView = () => addObject(() => onAddCamera(viewedCamera.projection, viewedCamera))
  /** Change this pane's inspection source without touching the render camera. */
  const chooseViewportCamera = (id: string) => {
    chooseView(`source:${id}`)
    setMenu(null); setQuickMenu(undefined); host.current?.focus({ preventScroll: true })
  }
  const cameraMenu = <div className={styles.cameraMenu}>
    <button type="button" className={styles.cameraChoice} disabled={!sceneObjectsAvailable}
      onClick={() => addObject(() => onAddCamera('perspective', modelViewPreset(viewedCamera, 'perspective')))}>Add Camera</button>
    <button type="button" className={styles.cameraChoice} disabled={!sceneObjectsAvailable} title={createCameraShortcut}
      onClick={addCameraFromView}>Create Camera from View</button>
    {previewSource && <button type="button" className={styles.cameraChoice} onClick={() => {
      chooseView('inspection'); setMenu(null); setQuickMenu(undefined); host.current?.focus({ preventScroll: true })
    }}>Return to inspection view</button>}
    {cameras.map(camera => <button key={camera.id} type="button" className={styles.cameraChoice}
      aria-pressed={pane.sourceId === camera.id} onClick={() => chooseViewportCamera(camera.id)}>{camera.name}</button>)}
    {!cameras.length && <p tabIndex={0}>No scene cameras</p>}
  </div>
  const quickLocked = draftDisabled || model.editor.isTransactionActive()
  const toolbarOwner = useRef(Symbol('model-toolbar-pane')).current
  const publishingToolbar = toolbarBindings && controls.active && controls.visible ? toolbarBindings : undefined
  useLayoutEffect(() => {
    if (!publishingToolbar) return
    const changeTool = (id: ModelViewportTool) => ({
      onSelect: () => { chooseTool(id); host.current?.focus({ preventScroll: true }) },
      current: tool === id, disabled: !tools.some(item => item.id === id),
    })
    const actions: ModelToolbarActions = {
      select: changeTool('select'), move: changeTool('move'), rotate: changeTool('rotate'), scale: changeTool('scale'),
      local: { onSelect: () => changeTransformSpace('local'), current: transformSpace === 'local' },
      scene: { onSelect: () => changeTransformSpace('scene'), current: transformSpace === 'scene' },
      view: { onSelect: () => changeTransformSpace('view'), current: transformSpace === 'view' },
      snap: { onSelect: () => updateSnap({ ...snapSettings, enabled: !snapSettings.enabled }), current: snapSettings.enabled, disabled: sourceDisabled },
      snapAngle: { onSelect: () => updateSnap({ ...snapSettings, angle: !snapSettings.angle }), current: snapSettings.angle, disabled: sourceDisabled },
      snapScale: { onSelect: () => updateSnap({ ...snapSettings, scale: !snapSettings.scale }), current: snapSettings.scale, disabled: sourceDisabled },
      frame: { onSelect: () => frame(), disabled: !resource },
      alignView: { onSelect: () => onUseView(viewedCamera), disabled: sourceDisabled },
    }
    publishingToolbar.publish(toolbarOwner, actions)
  })
  useLayoutEffect(() => () => publishingToolbar?.publish(toolbarOwner), [publishingToolbar, toolbarOwner])

  const canOpenAddMenu = primitivesAvailable || sceneObjectsAvailable || canAddModel && !sourceDisabled
  const editObject = editSelection && data.modeling?.objects.find(object => object.id === editSelection.objectId)
  const editMesh = nativeRig?.loopMesh ?? (editObject && objectMeshSnapshot(editObject))
  const edgeSelection = meshInteraction && controls.visible && editSelection?.mode === 'edge' && !sourceDisabled && !uvPreview
    && !isModelNavigationTool(tool) && !nativeRig?.loopMesh ? editSelection : undefined
  const edgePicker = resource?.inspector?.poly
  const edgePathPreview = useModelEdgePath({ mesh: edgeSelection && editMesh, ids: edgeSelection?.ids, ownerWindow,
    pickEdge: edgeSelection && edgePicker ? ({ x, y }) => edgePicker.pick(data, edgeSelection.objectId, 'edge', x, y, size.width, size.height,
      { ...view, polyXray: edgeSelection.xray, polyIgnoreBackfacing: edgeSelection.ignoreBackfacing }, lookup) ?? undefined : undefined,
  })
  /** Borrow a component gesture only over an eligible selected hit, then retain camera navigation elsewhere. */
  function beginMeshComponentDrag(event: ReactPointerEvent<Element>) {
    const surface = canvas.current, poly = resource?.inspector?.poly
    if (!surface || !poly || !editSelection || sourceDisabled || uvGizmo || uvPreview || zHeld.current || tool !== 'select' || gesture.current) return false
    const kind = meshDragForModifiers(editSelection.mode, event)
    if (!kind) return false
    const bounds = surface.getBoundingClientRect()
    const point = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
    const editView = { ...view, polyXray: editSelection.xray, polyIgnoreBackfacing: editSelection.ignoreBackfacing }
    const hit = poly.pick(data, editSelection.objectId, editSelection.mode, point.x, point.y, size.width, size.height, editView, lookup)
    if (!hit || !editSelection.ids.includes(hit)) return false
    const height = viewedCamera.projection === 'orthographic' ? viewedCamera.orthoHeight
      : 2 * viewedCamera.distance * Math.tan(viewedCamera.fov * Math.PI / 360)
    const localScale = Math.abs(sourceData.scale * (editObject?.scale ?? 1))
    const started = meshDrag.begin(event, surface, ownerWindow ?? window, kind,
      height / size.height / Math.max(1e-9, localScale), () => {
        if (!event.shiftKey) return
        const path = isModelRingLoopModifier(event) ? edgePathPreview.pick(point) : undefined
        onEditPick?.(path?.ids ?? [hit], 'add')
      }, failure => setError(String(failure)))
    if (started) host.current?.focus({ preventScroll: true })
    return started
  }
  const meshCursor = modelMeshCursor(meshDrag.phase ? 'bevel-face' : meshInteraction?.active)
  const cursorFeedback = useModelViewportCursor(cursorPreferences, tool, controls.visible && !menu && !quickMenu,
    meshCursor ?? (creation.kind || line.armed || emitterPick || uvPicking || surfaceTool || textureFaceTool || weightTool ? 'crosshair' : undefined),
    () => zHeld.current, (x, y) => {
      const inspector = resource?.inspector
      if (!inspector || sourceDisabled || gesture.current) return undefined
      if (editSelection && editSelection.mode !== 'object') {
        const { objectId, mode, xray, ignoreBackfacing } = editSelection
        const id = inspector.poly?.pick(data, objectId, mode, x, y, size.width, size.height,
          { ...view, polyXray: xray, polyIgnoreBackfacing: ignoreBackfacing }, lookup)
        if (!id) return undefined
        return { selected: editSelection.ids.includes(id), component: mode === 'vertex' ? 'vertex' : mode === 'edge' || mode === 'border' ? 'edge' : 'polygon',
          point: mode === 'vertex' ? polyProjection?.vertices[id] : undefined }
      }
      const hit = inspector.pick(data, x, y, size.width, size.height, view, lookup)
      return hit ? { selected: !!selection && modelSelectionKey(hit) === modelSelectionKey(selection) } : undefined
    })
  return <section aria-label={`3D viewport ${index + 1}`} className={styles.viewport} data-edge={toolbar} data-transform-space={transformSpace} data-active={controls.active} data-viewport-display={display}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) zHeld.current = false }}
    onKeyUp={event => { if (event.key.toLowerCase() === 'z') zHeld.current = false }}>
    {desktop && controls.active && <ModelDesktopSettings workspace={workspace} sections={[
      { id: 'viewport', content: <>{settingsPanel(true)}<ModelViewportDefaultsControls defaults={defaults} onChange={onDefaultsChange} />
        <ModelCursorControls settings={cursorPreferences} onChange={cursor => onDefaultsChange({ cursor })} /></> },
      { id: 'layout', content: <ModelViewportLayoutSettings layout={controls.layout} onLayout={controls.onLayout} /> },
    ]} />}
    {!rigThumbnail && <ModelViewportToolbar onViewKey={handleViewKey} menu={menu} onMenu={setMenu} edge={toolbar} tool={tool} tools={tools} onTool={chooseTool} add={addMenu()} settings={settingsPanel()} cameras={uvWorkspace ? undefined : cameraMenu} cameraShortcut={cameraShortcut} saveView={controls.saveView}
      desktopCommands={!!desktop && controls.active && controls.visible} modelingTools={[
        ...modelingTools,
        ...(modelingContext && modelingMenu && !sourceDisabled ? [...modelingMenu, modelingSelectionSection] : []),
        ...(desktopSceneTools ? [desktopSceneTools] : []),
      ]}
      createSections={createSections} viewSections={[
        { label: 'View Orientation', items: contextActions().view.items.filter(item => item.kind === 'action') },
        { label: 'Viewport Appearance', items: Object.entries(modelViewportDisplays).map(([key, label]) => ({
          ...editorMenuAction(label, () => { const next = readViewportDisplay(key); if (next) chooseDisplay(next) }),
          current: display === key,
        })) },
        { label: 'Framing', items: [{ ...editorMenuAction('Show Safe Frame', () => setSafeFrame(value => !value)),
          current: safeFrame, shortcut: safeFrameShortcut }] },
      ]}
      onFrame={resource?.inspector ? () => { frame(); host.current?.focus({ preventScroll: true }) } : undefined}
      selectionControls={<>
        <select aria-label="Transform axes" title="Transform axes" className={styles.transformSpace} value={transformSpace}
          onChange={event => { if (Object.hasOwn(modelTransformSpaces, event.target.value)) changeTransformSpace(event.target.value as ModelTransformSpace) }}>
          {Object.entries(modelTransformSpaces).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>

        {index === 0 && manualRig?.activeId && <button type="button" className={`${styles.trigger} ${styles.toolButton}`}
          disabled={!canMoveRigJoint} aria-label="Move Joint" aria-keyshortcuts="W" title="Move Joint · W" aria-pressed={manualRig.move}
          onClick={() => { manualRig.setMove(!manualRig.move); host.current?.focus({ preventScroll: true }) }}>
          <ModelToolIcon kind="move" />
        </button>}
        {!cleanPreview && (!inspectionTask || uvRegionAvailable && !textureFaceTool && !surfaceTool) && tool === 'select' && <ModelSelectionControls style={selectionStyle} onStyle={setSelectionStyle}
          containment={containment} onContainment={setContainment} vertical={pane.toolbar === 'left' || pane.toolbar === 'right'} />}
      </>} />}
    <div className="flex min-h-0 min-w-0 flex-1">
    <div ref={area} className={`relative flex-1 min-h-0 min-w-0 overflow-hidden ${safeFrame ? 'bg-gray-950' : ''} ${modelingContext ? styles.modelingSurface : ''}`}
      onPointerMove={event => {
        if (quickMenu) return
        const bounds = event.currentTarget.getBoundingClientRect()
        pointer.current = { x: event.clientX - bounds.left, y: event.clientY - bounds.top }
      }}
      onPointerLeave={() => { pointer.current = undefined }}>
    {overscan && <canvas ref={overscanCanvas} className="pointer-events-none absolute inset-0 h-full w-full opacity-[.35]"
      data-render-overscan="" aria-hidden="true" />}
    <div ref={host} data-model-viewport-canvas="" className="absolute overflow-hidden bg-gray-900 outline-none focus-visible:ring-2 focus-visible:ring-cyan-400"
      style={{ width: size.width, height: size.height, left: (areaSize.width - size.width) / 2, top: (areaSize.height - size.height) / 2 }}
      onContextMenu={e => e.preventDefault()} tabIndex={0} role={rigThumbnail ? 'button' : undefined}
      aria-label={rigThumbnail ? 'Use ' + viewName + ' in main viewport' : undefined}
      onClick={controls.onPromote ? event => { if (event.detail === 0) controls.onPromote?.() } : undefined}
      onKeyDown={e => {
        if (e.target !== e.currentTarget || e.defaultPrevented || creation.kind) return
        if (controls.onPromote) {
          if (handleGridKey(e) || e.metaKey || e.ctrlKey || e.altKey) return
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault(); e.stopPropagation(); if (!e.repeat) controls.onPromote()
          }
          return
        }
        if (index === 0 && manualRig && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (e.key === 'Escape' && (manualRig.drawing || manualRig.linking || manualRig.editingRest)) {
            e.preventDefault(); e.stopPropagation(); manualRig.cancel(); return
          }
          if (e.key === 'Enter' && manualRig.drawing) {
            e.preventDefault(); e.stopPropagation(); if (!e.repeat) manualRig.finish(); return
          }
        }
        if (e.key === 'Escape' && emitterEditor?.pick) { e.preventDefault(); e.stopPropagation(); emitterEditor.choose(); return }
        if (e.key === 'Escape' && uvSelection?.picking) { e.preventDefault(); uvSelection.onPick([], 'replace'); return }
        if (e.key === 'Escape' && (arrayTool || mirrorOpen || activeObjectTool==='clone')) {
          e.preventDefault()
          if (line.armed) line.cancel()
          else if (activeObjectTool==='clone') closeObjectTool()
          else if (arrayTool) closeArray()
          else closeMirror()
          return
        }
        if (e.key === 'Escape' && editSelection && !sourceDisabled) { e.preventDefault(); onExitEditMode?.(); return }
        if (editSelection && modelingContext) {
          const action = shortcutRegistry.resolve(e.nativeEvent, 'model3d')
          if (editSelection.mode === 'edge' && meshInteraction) {
            if (shortcutRegistry.resolve(e.nativeEvent, 'model3dEdge') === 'model3d.mesh.connect') {
              e.preventDefault(); e.stopPropagation()
              if (!sourceDisabled && !e.repeat) meshInteraction.connect()
              return
            }
            const direction = action === 'model3d.mesh.increase' ? 1 : action === 'model3d.mesh.decrease' ? -1 : 0
            if (direction && meshInteraction.adjustEdge(direction, measurement.gridBaseMeters / 10)) {
              e.preventDefault(); e.stopPropagation(); return
            }
          }
          const component = meshModeShortcuts.find(({ mode }) => action === `model3d.mesh.mode.${mode}`)
          if (component) {
            e.preventDefault(); e.stopPropagation()
            if (!sourceDisabled) modelingContext?.onSelectComponent(component.mode)
            return
          }
        }
        if ((e.ctrlKey || e.metaKey) && (e.key.toLowerCase()==='d'||e.code==='KeyD') && modelingContext && !(e.shiftKey&&e.altKey)) {
          e.preventDefault(); e.stopPropagation()
          if (!e.repeat && !editSelection && !sourceDisabled && !modelingContext.duplicateReason) {
            if(e.shiftKey)modelingContext.onCloneOptions?.()
            else if(e.altKey)modelingContext.onRepeatBatch?.()
            else modelingContext.onDuplicate?.()
          }
          return
        }
        if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'a' && modelingContext) {
          e.preventDefault(); e.stopPropagation()
          if (!editSelection && !modelingContext.arrayReason) openArray('array')
          return
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); if (!cleanPreview) selectAllInViewport(); return }
        if ((e.key === 'Delete' || e.key === 'Backspace') && !sourceDisabled && selections.length) { e.preventDefault(); if (!editSelection && !uvWorkspace && !textureFaceTool) onDeleteSelected(); return }
        if (e.key === 'ContextMenu' || e.shiftKey && e.key === 'F10') {
          e.preventDefault()
          if (cleanPreview || uvWorkspace || editSelection && uvPreview) return
          const anchor = e.currentTarget, rect = anchor.getBoundingClientRect()
          if (editSelection) onOpenMeshContextMenu(undefined, rect.left + 24, rect.top + 24, anchor, contextActions())
          else onOpenContextMenu(selection, rect.left + 24, rect.top + 24, anchor, contextActions(selection))
          return
        }
        if (handleViewKey(e) || e.altKey || e.ctrlKey || e.metaKey) return
        if (!e.shiftKey && e.key === ' ') {
          e.preventDefault(); e.stopPropagation()
          if (e.repeat || gesture.current || line.armed || emitterPick || uvPicking || menu) return
          setQuickMenu({ pointer: pointer.current })
          return
        }
        if (e.shiftKey) return
        const nextTool = modelViewportToolForKey(e.key)
        if (nextTool) {
          e.preventDefault(); e.stopPropagation()
          if (!isModelNavigationTool(nextTool) || !e.repeat) chooseTool(nextTool)
        }
      }}>
      <canvas ref={canvas} id={index === 0 ? 'model-detail-canvas' : `model-detail-canvas-${index + 1}`} aria-label="3D model view"
        className="absolute inset-0 h-full w-full touch-none" style={{ cursor: cursorFeedback.style }} data-cursor-kind={cursorFeedback.kind}
        onDragOver={!sourceDisabled && textureDrop ? acceptTextureDrag : undefined}
        onDrop={event => {
          if (!textureDrop || sourceDisabled || model.editor.isTransactionActive()) return
          const image = droppedTexture(event, textureDrop.assets)
          if (!image) return
          const bounds = event.currentTarget.getBoundingClientRect()
          const target = resource?.inspector?.pickTextureAssignment?.(sourceData, event.clientX - bounds.left,
            event.clientY - bounds.top, size.width, size.height, view, lookup)
          if (target) textureDrop.onDrop(target, image)
          else textureDrop.onMiss()
        }}
        onPointerMove={event => { edgePathPreview.move(event); hoverGrid(event); weightStroke.hover(event) }}
        onPointerLeave={() => { edgePathPreview.leave(); setGridCursor(undefined); weightStroke.leave() }} onPointerDown={e => {
        if (controls.onPromote) {
          if (e.button === 0) beginViewportPointer(e, null, controls.onPromote)
          return
        }
        if (meshDrag.finishScale(e)) return
        const bounds = e.currentTarget.getBoundingClientRect()
        const shiftEdgeClick = e.button === 0 && isModelRingLoopModifier(e) && !zHeld.current && !model.editor.isTransactionActive()
          && edgePathPreview.hasHit({ x: e.clientX - bounds.left, y: e.clientY - bounds.top })
        const navigation = shiftEdgeClick ? undefined : editNavigation(e)
        if (cleanPreview) {
          const mode = navigation ?? (e.button !== 0 ? inspectionPointerMode(e.button, e.shiftKey, e.altKey, e.ctrlKey) : null)
          beginViewportPointer(e, mode)
          return
        }
        if (!navigation && line.armed && e.button === 0) {
          host.current?.focus({ preventScroll: true })
          if (!sourceDisabled && !gesture.current && !model.editor.isTransactionActive()) {
            line.begin(e, { camera: viewedCamera, width: size.width, height: size.height, near: clipNear, far: clipFar, data },
              gridStep)
          }
          return
        }
        // The armed tool owns the drawing chord before primary-button navigation.
        if (creation.kind && (e.button === 0 || !navigation) && creation.begin(e)) {
          host.current?.focus({ preventScroll: true })
          return
        }
        if (index === 0 && !navigation && !e.button && manualRig && (manualRig.drawing || manualRig.linking)) {
          host.current?.focus({ preventScroll: true })
          const x = e.clientX - bounds.left, y = e.clientY - bounds.top
          beginViewportPointer(e, null, () => {
            if (manualRig.drawing) manualRig.place(x, y, viewedCamera, size.width, size.height, clipNear, clipFar)
            else {
              const hit = resource?.inspector?.pick(data, x, y, size.width, size.height, view, lookup)
              if (hit) manualRig.linkTarget(hit)
            }
          })
          return
        }
        if (!resource || gesture.current) return
        if (beginMeshComponentDrag(e)) return
        e.preventDefault(); host.current?.focus({ preventScroll: true })
        if (!navigation && (weightStroke.begin(e) || surfaceStroke.begin(e))) return
        const start = { x: e.clientX, y: e.clientY }
        const poly = resource.inspector?.poly
        const inspector = resource.inspector
        /** Use the frontmost rendered face for a click, preserving source UV IDs. */
        const pickUvAt = (point: { x: number; y: number }, operation: SelectionMode) => {
          if (sourceDisabled || !uvSelection?.picking || !inspector?.pickUvFace) return
          const { topology, target, mode, onPick } = uvSelection
          const hit = inspector.pickUvFace(data, target, point.x, point.y, size.width, size.height, view, lookup)
          const projected = hit && (mode === 'point' || mode === 'edge')
            ? inspector.projectUvFaces?.(data, target, [hit], size.width, size.height, view, lookup)[0] : undefined
          const id = hit && pickUvViewportComponent(topology, mode, hit, projected, point.x, point.y)
          onPick(id ? [id] : [], operation)
        }
        if (!navigation && uvRegionAvailable && uvSelection && !textureFaceTool && !surfaceTool && !emitterPick &&
          tool === 'select' && e.button === 0 && inspector?.projectUvFaces && inspector.pickUvFace) {
          const { topology, target, mode, onPick } = uvSelection
          const selectFrame = currentUvGesture.current
          gesture.current = new SelectionRegionSession(start, selectionStyle, selectionModeForModifiers(e), {
            eventTarget: ownerWindow ?? window,
            world: point => ({ x: point.x - bounds.left, y: point.y - bounds.top }),
            current: () => {
              const next = currentUvGesture.current
              const selected = next.selection
              return !!selected?.picking && selected.mode === mode && selected.topology === topology
                && selected.target.instanceId === target.instanceId && selected.target.nodeId === target.nodeId && selected.target.meshId === target.meshId
                && next.data === selectFrame.data && next.resource === selectFrame.resource && !next.sourceDisabled
                && next.isolated === selectFrame.isolated && currentCamera.current === viewedCamera
                && next.width === selectFrame.width && next.height === selectFrame.height
                && next.clipNear === selectFrame.clipNear && next.clipFar === selectFrame.clipFar
            },
            query: region => uvViewportComponentsInRegion(topology, mode,
              inspector.projectUvFaces!(data, target, uvComponentIds(topology, 'face'), size.width, size.height, view, lookup),
              region, containment),
            click: pickUvAt,
            show: setSelectionRegion,
            select: (keys, operation) => onPick(Array.from(keys), operation),
            closed: () => { gesture.current = null },
          }, { pointerId: e.pointerId, currentTarget: e.currentTarget })
          return
        }
        if (beginMeshComponentDrag(e)) return
        if (!navigation && poly && editSelection && editSelection.mode !== 'object' && !sourceDisabled && !uvGizmo && !uvPreview && (tool === 'select' || shiftEdgeClick) && e.button === 0) {
          const editView = { ...view, polyXray: editSelection.xray, polyIgnoreBackfacing: editSelection.ignoreBackfacing }
          gesture.current = new SelectionRegionSession(start, selectionStyle, selectionModeForModifiers(e), {
            eventTarget: ownerWindow ?? window,
            world: point => ({ x: point.x - bounds.left, y: point.y - bounds.top }),
            current: () => currentEditSelection.current === editSelection && latest.current.previewLayer.model3d === data && currentCamera.current === viewedCamera,
            query: region => new Set(poly.selectRegion(data, editSelection.objectId, editSelection.mode, region, containment, size.width, size.height, editView, lookup)),
            select: (ids, selectionMode) => onEditPick?.(Array.from(ids), selectionMode),
            click: (point, selectionMode) => {
              const path = shiftEdgeClick ? edgePathPreview.pick(point) : undefined
              if (path) { onEditPick?.(path.ids, 'add'); return }
              const id = poly.pick(data, editSelection.objectId, editSelection.mode, point.x, point.y, size.width, size.height, editView, lookup)
              onEditPick?.(id ? [id] : [], selectionMode)
            },
            show: setSelectionRegion,
            closed: () => { gesture.current = null },
          }, { pointerId: e.pointerId, currentTarget: e.currentTarget })
          return
        }
        if (!navigation && !editSelection && !uvWorkspace && !textureFaceTool && !emitterPick && !uvPreview && e.button === 0
          && (tool === 'select' || bodyHandle && transformTool === 'move' && !e.altKey && !e.ctrlKey)) {
          const mode = selectionModeForModifiers(e)
          const hit = inspector?.pick(data, e.clientX - bounds.left, e.clientY - bounds.top, size.width, size.height, view, lookup)
          if (bodyHandle && !e.altKey && !e.ctrlKey && hit?.instanceId === SCENE_OBJECT_SELECTION_INSTANCE && hit.nodeId === editableSceneObject?.id) {
            beginScenePoint(e, bodyHandle)
            return
          }
          if (!hit && tool === 'select') {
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
        const mode = navigation ?? (e.button !== 0 || e.altKey || e.ctrlKey
          ? inspectionPointerMode(e.button, e.shiftKey, e.altKey, e.ctrlKey) : null)
        /** Pick the active logical component with the same visibility rules for both buttons. */
        const pickComponent = (point: Pick<PointerEvent, 'clientX' | 'clientY'>) => editSelection && editSelection.mode !== 'object'
          ? resource.inspector?.poly?.pick(data, editSelection.objectId, editSelection.mode, point.clientX - bounds.left,
            point.clientY - bounds.top, size.width, size.height,
            { ...view, polyXray: editSelection.xray, polyIgnoreBackfacing: editSelection.ignoreBackfacing }, lookup)
          : undefined
        const canClickSelect = !creation.kind && !line.armed && (emitterPick || !isModelNavigationTool(tool))
        beginViewportPointer(e, mode, p => {
          if (e.button === 0 && canClickSelect) {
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
            } else if (uvPicking) {
              pickUvAt({ x: p.clientX - bounds.left, y: p.clientY - bounds.top }, selectionModeForModifiers(e))
            } else if (editSelection && editSelection.mode !== 'object') {
              const id = pickComponent(p)
              onEditPick?.(id ? [id] : [], selectionModeForModifiers(e))
            } else if (!editSelection && !uvPreview && !uvWorkspace) onSelect(resource.inspector?.pick(data, p.clientX - bounds.left, p.clientY - bounds.top, size.width, size.height, view, lookup) ?? undefined, selectionModeForModifiers(e))
          }
          const anchor = host.current
          if (e.button === 2 && anchor && !uvPreview && !uvWorkspace) {
            if (editSelection) onOpenMeshContextMenu(pickComponent(p) ?? undefined, p.clientX, p.clientY, anchor, contextActions())
            else {
              const target = resource.inspector?.pick(data, p.clientX - bounds.left, p.clientY - bounds.top, size.width, size.height, view, lookup)
              onOpenContextMenu(target ?? undefined, p.clientX, p.clientY, anchor, contextActions(target ?? undefined))
            }
          }
        })
      }} />
      {controls.visible && selection && model.timeline && !cleanPreview && !model.crossfade && !model.playback.isPlaying && <>
        {animationOverlays?.ghost && <ModelMotionGhost model={model} selection={selection} resource={resource} lookup={lookup} view={motionOverlayView} />}
        {animationOverlays?.paths && <ModelMotionPath model={model} selection={selection} view={motionOverlayView} resource={resource} lookup={lookup} />}
      </>}
      {!cleanPreview && <>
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
      {controls.active && line.guide && <svg aria-hidden="true" className="pointer-events-none absolute inset-0 z-[5] h-full w-full">
        <line {...line.guide} stroke="#67e8f9" strokeWidth="2" strokeDasharray="5 3" />
      </svg>}
      {mirrorPreview?.sourceIds.every(id => duplicationData.modeling?.objects.some(object => object.id === id)) && <ModelObjectArrayPreview data={duplicationData} plan={mirrorPreview} label="Object Mirror preview bounds" camera={viewedCamera}
        width={size.width} height={size.height} clipNear={clipNear} clipFar={clipFar} />}
      {arrayPreview && <ModelObjectArrayPreview data={duplicationData} plan={arrayPreview} camera={viewedCamera} width={size.width} height={size.height} clipNear={clipNear} clipFar={clipFar} />}
      <ModelCreationWire draft={creation.draft} color={creation.wireColor} data={sourceData} camera={viewedCamera} width={size.width} height={size.height} near={clipNear} far={clipFar} />
      <ModelCreationDimensions draft={creation.draft} stage={creation.stage} data={sourceData} camera={viewedCamera}
        width={size.width} height={size.height} near={clipNear} far={clipFar} measurement={measurement} />
      <ModelCreationPanel tool={creation} measurement={measurement} onNumeric={() => { if (canvas.current) creation.numeric(canvas.current) }} />
      <ModelSelectionRegion region={selectionRegion} width={size.width} height={size.height} />
      {editSelection && editMesh && <ModelPolyOverlay
        mesh={editMesh} candidateEdges={nativeRig?.loopEdges} edgePath={edgePathPreview.candidate} softWeights={vertexSoftWeights}
        projection={polyProjection} selection={editSelection} width={size.width} height={size.height} />}
      {(meshDrag.phase === 'scale' || meshInteraction?.error) && <p role="status" className="pointer-events-none absolute bottom-9 left-2 rounded bg-gray-950/85 px-2 py-1 text-xs text-slate-100">
        {meshInteraction?.error ?? 'Move to scale the bevel cap. Click or press Enter to apply.'}
      </p>}
      {rigInstanceId && jointPoints && <ModelRigOverlay projection={jointPoints} active={nativeRig?.activeBone ?? selection?.nodeId}
        draftBones={nativeRig?.draftBones} onHelper={rigThumbnail ? undefined : nativeRig?.onHelper}
        separateHelpers={!!manualRig?.handles.length} width={size.width} height={size.height} />}
      {manualRig && <ModelBoneAuthoringOverlay key={manualRig.scope} controls={manualRig} camera={viewedCamera} width={size.width} height={size.height}
        near={clipNear} far={clipFar} interactive={!sourceDisabled && !controls.onPromote && index === 0} />}
      {weightTool && <ModelWeightPaintOverlay source={weightStroke.preview ?? weightTool.source} boneId={weightTool.boneId}
        vertices={skinPoints} cursor={weightStroke.cursor} radius={weightTool.brush.radius} width={size.width} height={size.height} />}
      {!uvGizmo && !creation.kind && !line.armed && activeGizmo && selection && <ModelTransformOverlay gizmo={activeGizmo} camera={viewedCamera} tool={transformTool} uniformScale={uniformScale}
        canTransform={canTransform} width={size.width} height={size.height} hoveredAxis={hoveredAxis} activeAxis={activeAxis}
        cursor={transformTool && cursorPreferences.contextual ? modelCursorStyle(transformTool, cursorPreferences) : undefined}
        target={targetSelected && editableSceneObject ? editableSceneObject.kind === 'light' ? 'light target' : 'camera target' : assembly ? 'model assembly' : 'object'}
        onHover={setHoveredAxis} onBegin={beginGizmo} onBeginPlane={beginPlane} onNudge={nudge} />}
      {quickAppearance && !uvGizmo && controls.active && workspace === 'modeling' && !creation.kind && !line.armed &&
        <ModelQuickAppearance content={quickAppearance} point={gizmo?.origin ?? { x: size.width / 2, y: size.height / 2 }}
          width={size.width} height={size.height} />}
      {meshDrag.phase && <p role="status" className="pointer-events-none absolute bottom-9 left-2 rounded bg-gray-950/90 px-2 py-1 text-xs text-cyan-100">
        {meshDrag.phase === 'height' ? 'Bevel height · release to adjust cap scale' : 'Bevel cap scale · move pointer, then click to apply'}
      </p>}
      {cursorPreferences.snapMarks && gridCursor && !snapHit?.screen && <ModelSnapMark point={gridCursor} kind="grid" width={size.width} height={size.height} />}
      {snapHit?.screen && <>
        {cursorPreferences.snapMarks && <ModelSnapMark point={snapHit.screen} kind={snapHit.grid ? 'grid' : snapHit.target?.type ?? 'origin'} width={size.width} height={size.height} />}
        <p role="status" aria-label="3D Snap target" className="pointer-events-none absolute bottom-9 left-2 rounded bg-gray-950/90 px-2 py-1 text-xs text-amber-200">
          Snap · {snapHit.grid ? 'Grid' : snapHit.target?.type === 'scene-origin' ? 'Scene origin' : `${snapHit.target?.type} · ${snapHit.target?.id}`} · axis alignment
        </p>
      </>}
      {emitterEditor && <ModelEmitterViewportOverlay editor={emitterEditor} projection={emitterProjection} width={size.width} height={size.height} />}
      {emitterGizmo && emitterEditor && !emitterEditor.pick && <ModelTransformOverlay target="emitter"
        gizmo={emitterGizmo} camera={viewedCamera} tool="move" uniformScale={false} canTransform={!sourceDisabled}
        width={size.width} height={size.height} hoveredAxis={hoveredAxis} activeAxis={activeAxis}
        onHover={setHoveredAxis} onBegin={beginEmitter} onNudge={nudgeEmitter} />}
      {editableSceneObject && [bodyHandle, targetHandle].map(handle => handle && <ModelSceneAimHandle key={handle.field}
        point={handle.field === 'target' && targetMarkerOffset ? { ...handle.point, x: handle.point.x + targetMarkerOffset } : handle.point}
        kind={editableSceneObject.kind} body={handle.field === 'position'} active={handle.active}
        dragEnabled={handle.field === 'target' || transformTool === 'move'}
        onSelect={() => chooseScenePivot(handle.field)}
        onBegin={event => beginScenePoint(event, handle)}
        onNudge={(dx, dy) => {
          if (model.editor.isTransactionActive() || handle.field === 'position' && transformTool !== 'move') return
          chooseScenePivot(handle.field)
          model.playback.handlePause()
          model.updateLayer({ ...model.previewLayer, model3d: handle.edit(data, dx, dy) })
        }} />)}
      {uvGizmo && <ModelUvGizmoOverlay gizmo={uvGizmo} camera={viewedCamera} width={size.width} height={size.height} clipNear={clipNear} clipFar={clipFar}
        tool={projectionTool} onToolChange={chooseTool} />}
      </>}
      {safeFrame && <div className="pointer-events-none absolute inset-0 z-[5] border border-cyan-300/75" role="img" aria-label="Render safe frame" data-output-aspect={outputAspect} />}
      <div ref={cursorFeedback.guide} aria-hidden="true" className={styles.cursorFeedback}
        data-crosshair={cursorPreferences.crosshair} data-highlight={cursorPreferences.highlight}>
        <div className={styles.cursorTarget} />
      </div>
      {safeArea && <div className="pointer-events-none absolute z-[5] inset-[5%] border border-dashed border-slate-100/70" aria-label="90 percent camera safe area" />}
      {!rigThumbnail && size.width >= 220 && size.height >= 165 && <ModelViewCube camera={viewedCamera} onCamera={emitCamera} onViewKey={handleViewKey}
        compact={inspectionTask || workspace === 'animation' || controls.layout !== 'single' || size.width < 360 || size.height < 250} />}
      {!modelingContext && !rigThumbnail && <p aria-label="Current viewport view" title={viewName} className="pointer-events-none absolute left-2 top-2 max-w-[calc(100%-1rem)] truncate rounded bg-gray-950/85 px-2 py-1 text-xs text-slate-100">{viewName}{contextLabel && <> · <strong>{contextLabel}</strong></>}</p>}
      <div className="pointer-events-none absolute bottom-2 left-2 right-2 flex flex-col items-start gap-1">
        {weightTool && <ModelWeightPaintLegend />}
        {weightTool && weightStroke.status && <p role="status" className="rounded bg-gray-950/85 px-2 py-1 text-xs text-slate-100">{weightStroke.status}</p>}
        {rigInstanceId && !!jointPoints?.limitedEyes?.length && <p role="status" className="rounded bg-gray-950/85 px-2 py-1 text-xs text-amber-200">
          Focus outside eye limits · {jointPoints.limitedEyes.join(', ')}
        </p>}
        {rigInstanceId && !error && <ModelRigDiagnostic status={jointPoints?.ikStatus} />}
        {sourceRemoved && <p role="status" className="rounded bg-gray-950/85 px-2 py-1 text-xs text-amber-200">View source is unavailable. Showing the perspective view.</p>}
        {gridVisible && !rigThumbnail && <p aria-label="Visible grid spacing" className="rounded bg-gray-950/85 px-2 py-1 text-xs text-slate-200">
          1 major square = {formatModelLength(visibleGridStep(viewedCamera, size.width, size.height, gridStep || measurement.gridBaseMeters), measurement)}
        </p>}
      </div>
      {!resource && <p className="absolute top-10 left-2 text-sm text-gray-400">Preparing 3D source…</p>}
      {error && <p role="alert" className="absolute bottom-2 left-2 right-2 text-xs text-amber-200 bg-gray-950 p-2">{error}</p>}
    </div>
    {modelingContext && <ModelingViewportControls context={{ ...modelingContext,
      editingLocked: cleanPreview || modelingContext.editingLocked,
      onSelectComponent: mode => {
        modelingContext.onSelectComponent(mode)
        host.current?.focus({ preventScroll: true })
      },
    }} selection={editSelection} viewName={viewName} />}
    {quickMenu && <ModelViewportQuickMenu size={areaSize} pointer={quickMenu.pointer} onClose={restoreFocus => {
      setQuickMenu(undefined)
      if (restoreFocus) host.current?.focus({ preventScroll: true })
    }} actions={[
      { label: 'Add object…', icon: 'plus', disabled: quickLocked || !canOpenAddMenu, submenu: addMenu(true) },
      ...(!uvWorkspace ? [{ label: 'Scene cameras', icon: 'film' as const, submenu: cameraMenu }] : []),
      { label: 'Render…', icon: 'image', disabled: quickLocked, perform: onRender },
      { label: editSelection ? 'Object Mode' : 'Edit Mesh', icon: 'edit',
        disabled: quickLocked || cleanPreview || !modelingContext || modelingContext.editingLocked || !editSelection && !!modelingContext.unavailable,
        perform: () => modelingContext?.onEdit(!editSelection) },
      { label: 'Assign material…', icon: 'layers', disabled: quickLocked || !materialMenu, submenu: materialMenu },
      { label: 'Frame selection', icon: 'fit', disabled: !resource?.inspector, perform: () => frame() },
    ]} />}
    {modelingContext && toolsHost && controls.active && controls.visible && createPortal(
      <PanelOwnerDocument.Provider value={toolsHost.ownerDocument}>
        <DropdownButton label="Object Tools" ariaLabel="Object Tools" appearance="desktop-menu" sections={modelingTools}
          triggerContent={<WelcomeIcon name="toolbox" size={17} />} />
        <ModelSnapButton enabled={snapSettings.enabled} onOpen={onOpenSnap} />
        <DropdownButton label="Selection Area" ariaLabel="Selection Area" appearance="desktop-menu" disabled={sourceDisabled} sections={[{ label: 'Selection Area', items: areaSelectionActions }]}
          triggerContent={<WelcomeIcon name="fit" size={17} />} />
      </PanelOwnerDocument.Provider>, toolsHost)}
    </div>
    {(workspace === 'animation' || workspace === 'render' && outputCameras.length > 0) && controls.active && controls.visible && <ModelCameraStrip
      cameras={outputCameras} data={sourceData} resource={resource} lookup={lookup} active={pane.sourceId} aspect={outputAspect} compact={workspace === 'render'}
      onCamera={chooseViewportCamera} onAdd={addCameraFromView} description={sceneObjectsAvailable ? undefined : 'Finish the current edit first.'} />}
    </div>
  </section>
}
