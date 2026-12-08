'use client'
import { makeSurfaceMaskAsset } from '@/lib/mesh2d/surfaceMask/codec'
import { surfaceMaskForDocument } from '@/lib/mesh2d/surfaceMask/controller'
import { particleBakeForDocument } from '@/lib/particles/bake/ParticleBakeController'
import type { LayerTextureTarget } from '@/components/imageEditor/ImageEditorWorkspace'
import type { LayerImageActionHandlers } from '@/components/paint/LayerImageActions'
import { TextureWorkspace } from '@/components/imageEditor/TextureWorkspace'
import type { Asset as TextureSourceAsset } from '@/lib/types'
import { emptyModelSceneDocument } from '@/lib/model3d/source/emptyModelScene'
import { useState, useCallback, useMemo, useRef, useEffect, useSyncExternalStore } from 'react'
import { activateAddLayerItem } from '@/components/layers/add/activateAddLayerItem'
import { hasItemDetailEntry } from '@/lib/editor/detail'
import { useSelectionTimelineReveal } from '@/components/layerHierarchy/useSelectionTimelineReveal'
import { useItemDetail, useInactiveDetailSurface } from '@/components/detail/useItemDetail'
import { ItemDetailWorkspace } from '@/components/detail/ItemDetailWorkspace'
import { ModelDetailHeaderHost } from '@/components/detail/model3d/ModelDetailHeaderHost'
import type { Layer, ChronoScene, TimelineSettings } from '@/lib/types'
import { DEFAULT_TIMELINE_SETTINGS } from '@/lib/types'
import {
  emptyScene,
  newTimeline,
  cloneLayerForDuplicate,
} from '@/lib/defaults'
import { layerRegistry } from '@/lib/registry'
import { useShapeCreationTool } from '@/components/canvas/placement/useShapeCreationTool'
import { ensureInteractionTracePersistence } from '@/components/canvas/interactions/diagnostics'
import { acquireDiagnosticSharing } from '@/lib/diagnostics/browser/sharing'
import { DiagnosticConsentPrompt } from '@/components/resources/diagnostics/DiagnosticConsentPrompt'
import { acquireEditorAnalytics, editorAnalytics } from '@/lib/editor/analytics'
import { EditorAnalyticsConsentPrompt } from '@/components/resources/analytics/EditorAnalyticsControls'
import { computeTimelineCycleEnd, hasInfinitePlayback } from '@/lib/evaluator'
import { keyframePlaybackRange } from '@/lib/timeline/keyframePlaybackRange'
import { MotionKeysPanel } from '@/components/canvas/motion/MotionKeysPanel'
import { EditorDisplayBoundary } from '@/components/editorDisplay/EditorDisplayBoundary'
import { useEditorDisplayAvailable } from '@/components/editorDisplay/useEditorDisplay'
import { useEditorState }      from './hooks/useEditorState'
import { useTimelineAuthoring } from '@/components/timeline/authoring/useTimelineAuthoring'
import { sameKeyTime } from '@/lib/timeline/authoring/keyTimePolicy'
import { authoringTime } from '@/lib/timeline/authoring/timelineNavigation'
import { usePlayback }         from './hooks/usePlayback'
import { useKeyboard }         from './hooks/useKeyboard'
import { useToolMode }         from './hooks/useToolMode'
import type { TimelineProperty } from './hooks/useKeyboard'
import type { ShortcutContext } from '@/lib/shortcuts'
import { deletionTargetForPanel, panelFromAttribute, shortcutContextForPanel, type EditorPanel } from '@/lib/editor/keyboardContext'
import { resolveSelectedKeyframes } from '@/lib/timeline/keyframeSelection'
import { buildViewportNudgeCommand } from '@/lib/editor/viewportNudge'
import { makeSelectionSoloCmd } from '@/lib/editor/selectionSolo'
import { combineLayerSelection, createLayerSelection, retainLayerSelection, toggleLayerSelection } from '@/lib/selection/layerSelection'
import { useSnapSettings }     from './hooks/useSnapSettings'
import { useKeyframeClipboard } from './hooks/useKeyframeClipboard'
import { useAssetCache }       from './hooks/useAssetCache'
import { openDocumentFilePicker } from '@/components/import/DocumentFilePicker'
import { ImportActivityBar } from '@/components/import/ImportActivityBar'
import { useImport }           from './hooks/useImport'
import { useVideoPlaybackSync } from './hooks/useVideoPlaybackSync'
import { useAudioEngine }      from './hooks/useAudioEngine'
import AudioOutputControls from '@/components/timeline/AudioOutputControls'
import { normalizedClipGain } from '@/lib/audio/audioRender'
import { makePatchAudioClipCmd } from '@/lib/editor/commands-audio'
import { useInteractiveRuntime } from './hooks/useInteractiveRuntime'
import { useTimelineGhost }     from '@/components/timeline/hooks/useTimelineGhost'
import { useFileVersioning } from './hooks/useFileVersioning'
import { useMCPBridge } from './hooks/useMCPBridge'
import MCPConnection, { type MCPConnectionHandle } from '@/components/MCPConnection'
import AgentHandoffDialog from '@/components/agentHandoff/AgentHandoffDialog'
import { buildAgentHandoffPrompt, captureAgentHandoffContext, type AgentHandoffContext, type AgentHandoffRequest } from '@/lib/agentHandoff/prompt'
import { agentHandoffStore } from '@/lib/agentHandoff/store'
import { editorDocumentEpoch } from '@/lib/mcp/source/EditorSourceIdentity'
import ProjectMenu from '@/components/TopToolbar/ProjectMenu'
import { SessionOutputProvider, useSessionIdentity } from '@/components/editorSession/SessionOutputContext'
import { createChoronoDemo } from '@/lib/editor/demo/createChoronoDemo'
import { readSessionProject } from '@/lib/editor/session/SessionProject'
import { EditorSessionBoundary } from '@/components/editorSession/EditorSessionBoundary'
import { LocalRecoveryStatus } from '@/components/editorSession/LocalRecoveryStatus'
import { useSceneSessionRecovery } from './hooks/useSceneSessionRecovery'
import type { BrowserRecoverySession } from '@/lib/editor/persistence/recovery/browserSessionRecovery'
import { InteractivePreviewButton } from '@/components/TopToolbar/InteractivePreviewButton'
import WelcomeScreen from '@/components/welcome/WelcomeScreen'
import ReleaseNotesDialog from '@/components/releaseNotes/ReleaseNotesDialog'
import ResourceMonitorPanel from '@/components/resources/ResourceMonitorPanel'
import { renderWorkMonitor } from '@/lib/resources/performance/RenderWorkMonitor'
import { useWelcomeScreen } from '@/components/welcome/useWelcomeScreen'
import { useReleaseNotes } from '@/components/releaseNotes/useReleaseNotes'
import { createWelcomeProject, type WelcomeProjectSettings } from '@/lib/editor/welcomeProject'
import {
  makeAddLayerCmd, makeDeleteLayerCmd, makeUpdateLayerCmd, makeToggleLayerCmd,
  makeDuplicateLayerCmd, makeMoveLayerCmd,
  makeBulkUpdateLayersCmd, makeBulkToggleFlagCmd,
  makeShowAllLayersCmd,
} from '@/lib/editor/commands-layer'
import { makeAssignMotionPathCmd } from '@/lib/editor/commands-motion-path'
import { makeBulkDeleteKfCmd, makeKeyframeLayerSnapshotCmd, type KfDeletion } from '@/lib/editor/commands-keyframe'
import { buildViewportKeyframeCommands, type ViewportLayerChange } from '@/lib/editor/viewportKeyframes'
import { makeAddLayerToTimelineCmd, makeRemoveLayerFromTimelineCmd } from '@/lib/editor/commands-timeline'
import { makeBatchCmd } from '@/lib/editor/commands-batch'
import { makeUpdateCompositionCmd } from '@/lib/editor/commands-composition'
import { makeConvertToSplineCmd } from '@/lib/editor/commands-convert'
import { prepareGeometryConversion, type ConversionTarget } from '@/lib/editor/commands-geometry-conversion'
import type { SplinePrimitiveKind } from '@/lib/types/spline'

/** Maps Add-Layer menu kinds → spline primitive kinds for draw mode (BL-73). */
const SPLINE_MENU_TO_KIND: Record<string, SplinePrimitiveKind> = {
  splineCircle: 'circle', splineLine: 'line', splineRect: 'rectangle',
  splineEllipse: 'ellipse', splineArc: 'arc', splineDonut: 'donut',
  splineNGon: 'ngon', splineStar: 'star', splinePen:'custom', splineFreehand:'freehand', splineSpiral:'spiral',
}
import { ANIMATION_PRESETS } from '@/lib/timeline/presets'
import LayerPanel      from '@/components/LayerPanel'
import { useLayerIsolation } from '@/app/hooks/useLayerIsolation'
import { useLayerDeletion } from './hooks/useLayerDeletion'
import { LayerIsolationBar } from '@/components/layerHierarchy/LayerFocusControls'
import type { TimelineRevealRequest } from '@/lib/timeline/hierarchy/TimelineRevealRequest'
import { makeMoveLayerInTreeCmd, makeGroupSiblingLayersCmd } from '@/lib/editor/branches/HierarchyCommands'
import { makeSetSubtreeFlagCmd } from '@/lib/editor/branches/SubtreeCommands'
import { buildSceneExplorerMenu, type SceneExplorerMenuHandlers } from '@/components/sceneExplorer/buildSceneExplorerMenu'
import { agentHandoffMenu } from '@/components/agentHandoff/menu'
import type { TimelineLayerEditing } from '@/components/timeline/TimelineLayerEditing'
import { DesktopSettings } from '@/components/desktop/DesktopSettings'
import { DesktopViewportToolDock } from '@/components/desktop/DesktopViewportToolDock'
import { desktopProjects } from '@/components/desktop/desktopProjects'
import { canPlaceProjectMedia, findProjectAsset } from '@/components/desktop/projectAssetDrag'
import { assignedLayerImageId, canAssignLayerImage, layerImageSize } from '@/lib/paint/layerImage'
import { imagePaintTargetSignature, makeAssignLayerImageCmd } from '@/lib/editor/commands-image-paint'
import { IMAGE_DOCUMENT_LIMITS } from '@/lib/asset/imageDocument'
import { isStaticImageFileName } from '@/lib/import/acceptFormats'
import { assetToLayer } from '@/lib/asset/assetToLayer'
import { makeAddAudioClipCmd } from '@/lib/editor/commands-audio'
import { migrateDesktopLayerDock } from '@/components/dock/migrateDockLayout'
import SceneExplorerPanel from '@/components/sceneExplorer/SceneExplorerPanel'
import SceneCanvas     from '@/components/SceneCanvas'
import { LayerEffectsPanel } from '@/components/panels/LayerEffectsPanel'
import type { PluginEffectType } from '@/lib/editor/defaultPluginEffect'
import { makeEditLayerEffectCmd, makeEditLayerMaskCmd, type EffectEdit, type MaskEdit } from '@/lib/editor/appearance/appearanceCommands'
import PropertiesPanel from '@/components/PropertiesPanel'
import GeometryEditPanel, { type GeometryModifierPreview } from '@/components/editorGeometry/GeometryEditPanel'
import type { SkinPaintSettings } from '@/components/skin2d/SkinPaintSettings'
import { modifierOutputReadOnly } from '@/lib/modifiers'
import { SplineModeControls } from '@/components/splineEdit/SplineModeControls'
import { useGeometryEditMode, type GeometryEditLevel } from '@/components/editorGeometry/useGeometryEditMode'
import type { MeshSelectionSummary } from '@/components/canvas/mesh2d/meshEditSelection'
import { useSplineDrawingPreferences } from '@/components/splineEdit/useSplineDrawingPreferences'
import { splineEditTools } from '@/components/splineEdit/tools/splineEditTools'
import { SplineEditInspector } from '@/components/splineEdit/SplineEditInspector'
import { usePivotPicking } from '@/components/rig2d/usePivotPicking'
import { useSplineAttachPicking } from '@/components/splineEdit/useSplineAttachPicking'
import { booleanOwner } from '@/lib/editor/boolean/operationPlan'
import { useBooleanPreview } from '@/components/booleanPreview/useBooleanPreview'
import { useSplineFillet } from '@/components/splineEdit/fillet/useSplineFillet'
import { useSplineChamfer } from '@/components/splineEdit/chamfer/useSplineChamfer'
import { useSplineBand } from '@/components/splineEdit/band/useSplineBand'
import { useSplineOutline } from '@/components/splineEdit/outline/useSplineOutline'
import { SplineToolsPanel } from '@/components/splineEdit/SplineToolsPanel'
import type { SplineEditMode } from '@/lib/spline/selection'
import { useSplineTangentClipboard } from '@/components/splineEdit/useSplineTangentClipboard'
import { useSplineEditSelection, type SplineEditRequest } from '@/components/splineEdit/useSplineEditSelection'
import { NumericPropertyProvider } from '@/components/inputs/expressions/NumericPropertyContext'
import { textToSplineData } from '@/lib/text/GlyphOutlineExtractor'
import { newSplineLayerFromData } from '@/lib/defaults'
import TimelinePanel   from '@/components/TimelinePanel'
import CurveEditor     from '@/components/timeline/CurveEditor'
import DopeSheetPanel  from '@/components/dope-sheet/DopeSheetPanel'
import JsonModal       from '@/components/JsonModal'
import WireParameterModal  from '@/components/wiring/WireParameterModal'
import { useWireModal }    from '@/app/hooks/useWireModal'
import FileMenu        from '@/components/TopToolbar/FileMenu'
import RasterExportDialog from '@/components/export/RasterExportDialog'
import SVGExportDialog   from '@/components/export/SVGExportDialog'
import SequenceExportDialog from '@/components/export/SequenceExportDialog'
import RenderSettingsDialog from '@/components/export/RenderSettingsDialog'
import { LottieExportDialog, type EditableAnimationExportFormat } from '@/components/export/LottieExportDialog'
import {useSceneOutputActions} from './hooks/useSceneOutputActions'
import ImportUrlModal    from '@/components/modals/ImportUrlModal'
import ImportPreviewModal from '@/components/modals/ImportPreviewModal'
import SpriteSheetImportModal from '@/components/modals/SpriteSheetImportModal'
import { COMPOSITION_IMPORT_ACCEPT, IMPORT_ACCEPT } from '@/lib/import/acceptFormats'
import type { ImportPreflight } from '@/lib/import/types'
import ToolGroup, {
  activateViewportTool, type ToolGroupProps,
  type ToolMode, type SelectionContainMode, type SelectionToolMode, isSelectionTool,
} from '@/components/TopToolbar/ToolGroup'
import ToastContainer  from '@/components/Toast/ToastContainer'
import { toast }       from '@/lib/toast/toast'
import KeyframeInspector from '@/components/panels/KeyframeInspector'
import CurveModifierStackPanel from '@/components/panels/CurveModifierStackPanel'
import ParametersPanel     from '@/components/panels/ParametersPanel'
import EventsPanel         from '@/components/panels/EventsPanel'
import MotionBindingPanel  from '@/components/panels/MotionBindingPanel'
import WiringListPanel     from '@/components/panels/WiringListPanel'
import SelectionPanel      from '@/components/panels/SelectionPanel'
import RuntimePreviewPanel from '@/components/panels/RuntimePreviewPanel'
import ChronoPlayerPanel from '@/components/panels/ChronoPlayerPanel'
import AssetsPanel         from '@/components/panels/AssetsPanel'
import StateMachinePanel       from '@/components/panels/StateMachinePanel'
import ScriptConsolePanel      from '@/components/panels/ScriptConsolePanel'
import ParticlePanel       from '@/components/particles/ParticlePanel'
import { useParticleSimulationSession } from '@/components/particles/useParticleSimulationSession'
import PhysicsSimulationsPanel from '@/components/physics/PhysicsSimulationsPanel'
import { usePhysicsBakeController } from '@/components/physics/usePhysicsBakeController'
import { DEFAULT_PHYSICS_VIEWPORT_OVERLAY_SETTINGS } from '@/components/physics/PhysicsViewportOverlayState'
import JobsBakePanel from '@/components/bake/JobsBakePanel'
import { GradientPreviewProvider } from '@/components/paint/GradientPreview'
import DockLayout       from '@/components/dock/DockLayout'
import { WorkbenchWindow } from '@/components/dock/WorkbenchWindow'
import DockOuterEdges, { ROOT_LEAF_ID } from '@/components/dock/DockOuterEdges'
import { DockDragProvider } from '@/components/dock/dragContext'
import { useDockLayout } from '@/components/dock/useDockLayout'
import { defaultLayout, findLeafOfPanel, removePanel } from '@/components/dock/layoutOps'
import { makeRegistry, type PanelDefinition, type PanelRegistry } from '@/components/dock/registry'
import CompositionPresetModal from '@/components/modals/CompositionPresetModal'
import ShortcutHelpModal      from '@/components/modals/ShortcutHelpModal'
import CloneModal             from '@/components/modals/CloneModal'
import { MirrorWindow } from '@/components/array/MirrorWindow'
import ArrayModal             from '@/components/modals/ArrayModal'
import { useArrayAuthoring } from '@/components/array/useArrayAuthoring'
import { makeCloneAlignCmd } from '@/lib/editor/commands-clone'
import { prepareCloneForest } from '@/lib/editor/commands-clone-forest'
import { LayerIndex } from '@/lib/scene/LayerIndex'
import { makeBakeRepeaterCmd } from '@/lib/editor/commands-repeater'
import { defaultCloneAlignOptions } from '@/lib/clone/CloneAlign'
import {
  canCreateShapeBoundaryMesh2D,
  newShapeBoundaryMesh2DLayer,
  newSplineBoundaryMesh2DLayer,
} from '@/lib/registry/definitions/mesh2d/Mesh2DDefinition'
import { targetsLayer } from '@/lib/timeline/TrackTargetParser'
// ── Mode system bootstrap ─────────────────────────────────────────────────────
import '@/lib/modes/bootstrap'
import { modeRegistry } from '@/lib/modes/ModeRegistry'
import type { DesktopMode, DesktopWorkspaceEntry } from '@/components/desktop/DesktopModeSelector'
import { DesktopHeader } from '@/components/desktop/DesktopHeader'
import type { ViewportGalleryLayout, ViewportGalleryProps } from '@/components/desktop/DesktopViewportGallery'
import { captureGraphicsViewport, useViewportPreviews, viewportPreviewPaths } from '@/components/desktop/viewportPreviews'
import { defaultModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import type { ProjectOpenTarget } from '@/components/desktop/desktopProjects'
import { DesktopProjectCenter } from '@/components/desktop/DesktopProjectCenter'
import { ProjectTree, type ProjectSceneTreeActions } from '@/components/desktop/ProjectTree'
import { activateProject2DScene, INITIAL_2D_SCENE_ID, project2DPlayhead, withProjectReimportedAssets } from '@/lib/editor/session/Project2DWorkspace'
import { makeGameCommand } from '@/lib/editor/session/GameWorkspace'
import { importedCompositionSource } from '@/lib/editor/session/External2DComposition'
import { applyGameAnimationEdit, applyGameAnimationSourceEdit, type GameAnimationAuthoringEdit } from '@/lib/game/animation/animationAuthoring'
import { setGameActorAnimationBinding } from '@/lib/game/componentAuthoring'
import { downloadGameWebPackage } from '@/lib/game/export/GameWebPackage'
import { collectGameSpriteVisuals } from '@/lib/game/sprite/gameSpriteSource'
import { resolveGameSpriteScenes } from '@/lib/game/sprite/gameSpriteVisual'
import { resolveGameTileMapScenes } from '@/lib/game/tilemap/tileMapVisual'
import { resolveGameModel, resolveGameModelVisuals } from '@/lib/game/model/gameModelSources'
import type { GameModelLink } from '@/lib/game/types'
import { PRIMITIVE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/poly/primitiveSource'
import { SHAPE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/creation/nativeShapeSource'
import { relocateGameLibraryFolders, withGameLibraryFolder, type GameLibrarySourceKind } from '@/lib/game/libraryFolders'
import { gameParticleEmitterOptions } from '@/lib/game/particles/gameParticleEmitter'
import { resolveGameComponents } from '@/lib/game/project'
import { useProject2DScenes } from '@/components/desktop/useProject2DScenes'
import { ProjectSceneNameDialog } from '@/components/desktop/ProjectSceneNameDialog'
import { LayerMediaDeletionDialog } from '@/components/desktop/LayerMediaDeletionDialog'
import { validateProjectModelName, type ProjectModelAssetGroup } from '@/lib/model3d/source/projectModelScenes'
import { makeRenameProjectModelCmd, makeProjectModelAssetCmd } from '@/lib/editor/commands-project-model'
import { useDesktopProjects } from '@/components/desktop/useDesktopProjects'
import { DesktopHelperDocs } from '@/components/desktop/DesktopHelperDocs'
import { DockPanelWindowPortals, dockedPanelLayout, dockWindowSections, useDockPanelWindows } from '@/components/desktop/DockPanelWindows'
import { DesktopViewportWorkspace } from '@/components/desktop/DesktopViewportWorkspace'
import { DesktopGameWorkspace } from '@/components/desktop/DesktopGameWorkspace'
import type { GameAnimationDocumentRequest } from '@/components/desktop/game/GameAnimationDocument'
import { useGameDock } from '@/components/desktop/game/GameDock'
import type { GameBuildOutput } from '@/components/desktop/game/GameOutputPanels'
import type { GameSourceEdit } from '@/components/desktop/game/gameAuthoring'
import { GameCompositionView } from '@/components/desktop/GameCompositionView'
import { desktopCreateSections, editorMenuAction } from '@/components/desktop/DesktopMenuBar'
import { desktopRender } from '@/components/desktop/desktopRender'
import { isDesktopEditor } from '@/components/desktop/desktopEnvironment'
import '@/components/desktop/desktopEditor.css'

const WORKBENCH_PANEL_IDS = [
  'layers', 'sceneExplorer', 'canvas', 'stateMachine', 'properties', 'timeline', 'curveEditor', 'dopeSheet',
  'projectTree', 'curveModifiers', 'parameters', 'events', 'motionBinding', 'wiring', 'selection', 'runtimePreview', 'assets',
  'particles', 'physicsSimulations', 'jobsBake', 'player', 'scriptConsole', 'resourceMonitor', 'geometryEdit', 'geometryModifiers', 'motionKeys', 'layerEffects', 'viewportHelpers',
]
const REQUIRED_DESKTOP_2D_PANELS = ['canvas'] as const

export default function BuilderPage() {
  return <EditorDisplayBoundary><EditorSessionBoundary>{session => <SessionOutputProvider sessionId={session.id}><BuilderWorkspace session={session} /></SessionOutputProvider>}</EditorSessionBoundary></EditorDisplayBoundary>
}

/** Source/editor owners mount only after the local recovery barrier completes. */
function BuilderWorkspace({ session }: { session: BrowserRecoverySession }) {
  const displayAvailable = useEditorDisplayAvailable()
  // Restore the user's same-tab diagnostic session before any authoring gesture;
  // the adapter owns storage/timer/pagehide cleanup independently of dock panels.
  useEffect(() => ensureInteractionTracePersistence(), [])
  // Recovery mounts this workspace in the renderer, after the desktop preload.
  const desktop = isDesktopEditor()
  const [desktopMode, setDesktopMode] = useState<DesktopMode>('2d')
  const [gamePreviewActive, setGamePreviewActive] = useState(false)
  const gamePreviewActiveRef = useRef(gamePreviewActive)
  gamePreviewActiveRef.current = gamePreviewActive
  const [showViewportGallery, setShowViewportGallery] = useState(false)
  const [graphicsViewportLayout, setGraphicsViewportLayout] = useState<ViewportGalleryLayout>('mosaic')
  const [showHelperDocs, setShowHelperDocs] = useState(false)
  const [viewportHelpersHost, setViewportHelpersHost] = useState<HTMLDivElement | null>(null)
  const [showDesktopSettings, setShowDesktopSettings] = useState(false)
  const [desktopMotionPath, setDesktopMotionPath] = useState(true)
  const [quickAppearance, setQuickAppearance] = useState(true)
  useEffect(() => {
    if (!desktop) return
    try {
      setDesktopMotionPath(localStorage.getItem('chorono.desktop.motion-path') !== 'off')
      setQuickAppearance(localStorage.getItem('chorono.desktop.quick-appearance') !== 'off')
    }
    catch { /* The session default remains available without storage. */ }
    return desktopProjects()?.onOpenSettings?.(() => setShowDesktopSettings(true))
  }, [desktop])
  const updateDesktopMotionPath = (visible: boolean) => {
    setDesktopMotionPath(visible)
    try { localStorage.setItem('chorono.desktop.motion-path', visible ? 'on' : 'off') }
    catch { /* Keep the current editor preference. */ }
  }
  const updateQuickAppearance = (visible: boolean) => {
    setQuickAppearance(visible)
    try { localStorage.setItem('chorono.desktop.quick-appearance', visible ? 'on' : 'off') }
    catch { /* Keep the current editor preference. */ }
  }
  const [showProjectDrawer, setShowProjectDrawer] = useState(false)
  const [showModelProjectTree, setShowModelProjectTree] = useState(true)
  const [sceneNameDialog, setSceneNameDialog] = useState<{ id?: string; name: string; document: AbortSignal; gameFolder?: string }>()
  const [saveProjectCopy, setSaveProjectCopy] = useState(false)
  const desktopModeRef = useRef<DesktopMode>('2d')
  const editing2d = desktopMode === '2d'
  const graphicsOpen = editing2d && !showViewportGallery
  const previews = useViewportPreviews()

  // ── Central scene state with history + transactions ──────────────────────
  const [initialScene] = useState(() => session.scene ?? createChoronoDemo())
  const sessionIdentity = useSessionIdentity()!
  const editor = useEditorState(initialScene, session.history)
  const [textureEditing, setTextureEditing] = useState(false)
  const [textureWorkspace, setTextureWorkspace] = useState<{ asset?: TextureSourceAsset; layerTarget?: LayerTextureTarget; meshTexture?: { layerId: string; expectedAssetId: string }; surfaceMask?: { id: string; timeMs: number }; document: AbortSignal } | null>(null)
  const physicsBake = usePhysicsBakeController(editor)
  const particleSimulation = useParticleSimulationSession(editor)
  const particleBake = particleBakeForDocument(editor)
  const surfaceMask = surfaceMaskForDocument(editor)
  const surfaceJob = useSyncExternalStore(surfaceMask.subscribe, surfaceMask.getSnapshot, surfaceMask.getSnapshot)
  const [surfaceSourcePick, setSurfaceSourcePick] = useState<{ layerId: string; particle: boolean; document: AbortSignal }>()
  const [pickedSurfaceSource, setPickedSurfaceSource] = useState<{ layerId: string; sourceId: string }>()
  useEffect(() => {
    if (!surfaceSourcePick) return
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); setSurfaceSourcePick(undefined) }
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [surfaceSourcePick])
  const [physicsViewportOverlay, setPhysicsViewportOverlay] = useState(DEFAULT_PHYSICS_VIEWPORT_OVERLAY_SETTINGS)
  const recovery = useSceneSessionRecovery(editor, session)
  useEffect(() => { if (!displayAvailable) editor.cancelTransaction() }, [displayAvailable, editor.cancelTransaction])
  useEffect(() => acquireDiagnosticSharing(() => !editor.isTransactionActive()), [editor.isTransactionActive])
  useEffect(() => acquireEditorAnalytics(), [])
  const {
    scene, canUndo, canRedo, dispatchCommand, resetScene, undo, redo,
    layerMetaById, getSiblingsInArray,
  } = editor
  const welcome = useWelcomeScreen(session.restored, desktop)
  const releaseNotes = useReleaseNotes(welcome.isReady, welcome.isOpen)

  // ── File versioning (browser-based scene persistence) ────────────────────
  // Writes scene to a user-chosen folder via the File System Access API:
  //  - sessions/<sessionId>/{name}.json → committed current + bounded history
  //  - same directory: {name}_TIMESTAMP.json → 10 min + manual versions
  // No server / MongoDB / Git — pure browser file output.
  const fileVersioning = useFileVersioning(editor.committedScene, {
    sessionId: sessionIdentity.id, history: editor.committedHistory,
    documentSignal:editor.getDocumentSignal(),
    interval_ms: 500,
    fallback_ms: 10000,
    snapshot_ms: 600000, // 10 minutes
    baseName: scene.composition.id || 'scene',
  })

  // ── Local UI selection / modal state (not part of scene history) ─────────
  const [layerSelection, setLayerSelection] = useState(() => createLayerSelection(scene.layers[0] ? [scene.layers[0].id] : [], scene.layers[0]?.id ?? null))
  const selectedLayerId = layerSelection.primaryId
  const [textEditRequestId, setTextEditRequestId] = useState<string | null>(null)
  // Legacy panel props accept Set; lend them a copy rather than mutable state.
  const selectedLayerIds = useMemo(() => new Set(layerSelection.selectedIds), [layerSelection.selectedIds])
  /** BL-73 — active spline primitive being drawn (null = not drawing). */
  const [splineDrawKind, setSplineDrawKind] = useState<SplinePrimitiveKind | null>(null)
  const [splineDrawTargetId, setSplineDrawTargetId] = useState<string | null>(null)
  const [splineContinuationPointId, setSplineContinuationPointId] = useState<string | null>(null)
  const [pendingSplineResult, setPendingSplineResult] = useState<SplineEditRequest | null>(null)
  const splineDrawingPreferences = useSplineDrawingPreferences()
  const { mode: toolMode, setMode: setToolMode, setPan: setPanMode, togglePan, chooseTool, selectionStyle, setSelectionStyle, transformSpace, setTransformSpace } = useToolMode()
  const changeToolMode = chooseTool
  const [manualPreview, setManualPreview] = useState(false)
  const [selectedTlId,     setSelectedTl]    = useState(() => project2DPlayhead(editor.committedHistory).timelineId)
  const [showJson,        setShowJson]      = useState(false)
  const [showCompModal,   setShowCompModal] = useState(false)
  // BL-05: WireParameterModal state — opened by PropertiesPanel 🔗, WiringListPanel, etc.
  const wireModal = useWireModal()
  const [showHelp,        setShowHelp]      = useState(false)

  // Clone modal source is captured at open time. The Array authoring adapter
  // below owns its independent multi-root source/time/document session.
  const [cloneModalSource, setCloneModalSource] = useState<Layer | null>(null)
  const [cloneModalIds, setCloneModalIds] = useState<string[]>([])
  const [cloneModalScene, setCloneModalScene] = useState<ChronoScene | null>(null)

  // ── Dock layout (drag-droppable panel tiling) ────────────────────────────
  // The id list must enumerate EVERY panel the registry exposes — the
  // validator rejects unknown/duplicate panels but allows closed/new panels
  // to be absent from an older saved layout. Keep in sync
  // with the registry below.
  const createEditorLayout = useCallback(() => defaultLayout({ assetsOnLeft: desktop }), [desktop])
  const panelIds = WORKBENCH_PANEL_IDS.filter(id => !desktop || id !== 'layers')
  const dock = useDockLayout(panelIds, {
    createDefault: createEditorLayout, requiredPanelIds: desktop ? REQUIRED_DESKTOP_2D_PANELS : undefined,
    migrateSaved: desktop ? migrateDesktopLayerDock : undefined,
  })

  // ── SM sub-mod toggle (BL-09) ────────────────────────────────────────────
  // The State Machine panel shares the canvas leaf as a tab. The toolbar
  // toggle (and Cmd+Shift+M) just switches the active tab — no separate "mode"
  // system. Dock tabs own navigation; this callback preserves the shortcut.
  const toggleSMMode = useCallback(() => {
    const leaf = findLeafOfPanel(dock.layout, 'stateMachine')
    if (!leaf) return
    const onSM = leaf.panels[leaf.activeIndex] === 'stateMachine'
    const other = leaf.panels.find((p) => p !== 'stateMachine') ?? 'canvas'
    dock.dispatchTab(leaf.id, onSM ? other : 'stateMachine')
  }, [dock])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'm' || e.key === 'M')) {
        const tag = (e.target as HTMLElement | null)?.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA') return
        e.preventDefault()
        toggleSMMode()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggleSMMode])

  // Fullscreen canvas — hides the dock and renders only the canvas leaf.
  const [fullscreenCanvas, setFullscreenCanvas] = useState(false)
  // Escape exits fullscreen
  useEffect(() => {
    if (!fullscreenCanvas) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFullscreenCanvas(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [fullscreenCanvas])
  const dockContainerRef = useRef<HTMLDivElement | null>(null)
  const layerFocusDocument = editor.getDocumentSignal()
  const layerIsolation = useLayerIsolation(scene, layerFocusDocument)
  const [modifierPreview, setModifierPreview] = useState<GeometryModifierPreview | null>(null)
  const modifierPreviewScene = useMemo(() => {
    if (!modifierPreview || modifierPreview.source.id !== selectedLayerId ||
        scene.layers.find(layer => layer.id === selectedLayerId) !== modifierPreview.source) return
    return { ...layerIsolation.scene, layers: layerIsolation.scene.layers.map(layer =>
      layer.id === selectedLayerId ? { ...modifierPreview.layer, hidden: layer.hidden } : layer) }
  }, [modifierPreview, selectedLayerId, scene.layers, layerIsolation.scene])
  const surfacePreviewScene = useMemo(() => {
    const look = surfaceMask.getPreviewLook(), clip = surfaceJob?.status === 'preview-ready' ? surfaceJob.preview : undefined
    if (!look || !clip || surfaceJob?.source.ownerId !== selectedLayerId) return modifierPreviewScene
    const base = modifierPreviewScene ?? layerIsolation.scene
    const asset = makeSurfaceMaskAsset('surface_mask_preview_' + surfaceJob.id, 'Surface mask preview', clip)
    return { ...base, assets: [...base.assets, asset], layers: base.layers.map(layer => layer.id !== selectedLayerId ? layer : {
      ...layer, surfaceMask2d: { version: 1 as const, assetId: asset.id, look, recipe: clip.recipe, enabled: true },
    }) }
  }, [layerIsolation.scene, modifierPreviewScene, selectedLayerId, surfaceJob, surfaceMask])
  /** UUID-based keyframe multi-selection — survives drag, persists across renders */
  const [storedSelectedKfIds, setSelectedKfIds] = useState<Set<string>>(() => new Set())
  /** A motion-key tool owns canvas arrows/delete while editing its selection. */
  const [motionKeyEditing, setMotionKeyEditing] = useState(false)
  const [motionControlsHost, setMotionControlsHost] = useState<HTMLDivElement | null>(null)
  const selectTimeline = useCallback((id: string) => {
    setSelectedTl(id)
    setSelectedKfIds(new Set())
  }, [])
  const selectedKeyframes = useMemo(
    () => resolveSelectedKeyframes(scene, selectedTlId, storedSelectedKfIds, layerIsolation.contentScope),
    [scene, selectedTlId, storedSelectedKfIds, layerIsolation.contentScope],
  )
  // Keep outside key selection dormant rather than authoring or deleting it.
  // Every keyboard/clipboard/panel callback consumes this effective selection.
  const selectedKfIds = useMemo(() => layerIsolation.contentScope
    ? new Set(selectedKeyframes.map(item => item.kf.id)) : storedSelectedKfIds,
  [layerIsolation.contentScope, selectedKeyframes, storedSelectedKfIds])
  // Timeline changes, undo and imports cannot leave invisible keys selected.
  useEffect(() => {
    const timeline = scene.timelines.find((tl) => tl.id === selectedTlId)
    if (!timeline) {
      const nextId = scene.timelines[0]?.id ?? ''
      if (nextId !== selectedTlId) selectTimeline(nextId)
    }
    const valid = new Set(timeline?.tracks.flatMap((track) => track.keyframes.map((key) => key.id)) ?? [])
    setSelectedKfIds((prev) => {
      const next = new Set(Array.from(prev).filter((id) => valid.has(id)))
      return next.size === prev.size ? prev : next
    })
  }, [scene.timelines, selectedTlId, selectTimeline])
  /** Editor preferences (snap, auto-key, graph editor mode) — outside undo */
  const [timelineSettings, setTimelineSettings] = useState<TimelineSettings>(DEFAULT_TIMELINE_SETTINGS)

  // ── Derived ──────────────────────────────────────────────────────────────
  /**
   * Global playback span. Has to fit the LONGEST per-timeline cycle —
   * for loopCount=N or pingPong, that means N×duration or 2×duration so the
   * evaluator's bounded-loop math gets a chance to trigger. composition's
   * own durationMs is the lower bound (manual override).
   */
  const maxDuration = useMemo(() => {
    let max = scene.composition.durationMs
    for (const tl of scene.timelines) {
      const end = computeTimelineCycleEnd(tl)
      if (end > max) max = end
    }
    return max
  }, [scene.timelines, scene.composition.durationMs])

  /** Whether the playhead should wrap back to 0 at maxDuration (true) vs.
   *  auto-pause (false). Wraps only if some timeline plays forever. */
  const wrapAtEnd = useMemo(() => hasInfinitePlayback(scene.timelines), [scene.timelines])
  const selectedLayer = scene.layers.find((l) => l.id === selectedLayerId) ?? null
  const selectedMeshAppearance=selectedLayer?.mesh2d?.appearance
  const selectedMeshTexture=selectedMeshAppearance?.kind==='texture'
    ?scene.assets.find(asset=>asset.id===selectedMeshAppearance.textureAssetId&&asset.type==='image')
    :undefined
  const splineTangentClipboard = useSplineTangentClipboard(editor.getDocumentSignal())
  const splineEdit = useSplineEditSelection(selectedLayerIds.size <= 1 ? selectedLayer : null, editor.getDocumentSignal())
  const geometryEdit = useGeometryEditMode(selectedLayerIds.size === 1 ? selectedLayer : null, splineEdit, editor.getDocumentSignal())
  const [editPivot,setEditPivot]=useState<{x:number;y:number}|null>(null)
  const [skinPaint, setSkinPaint] = useState<SkinPaintSettings | null>(null)
  useEffect(() => setSkinPaint(null), [editor.getDocumentSignal()])
  const [meshSelection, setMeshSelection] = useState<MeshSelectionSummary | null>(null)
  const componentSelectionKey = JSON.stringify([selectedLayerId,geometryEdit.active,geometryEdit.mode,selectedLayer?.mesh2d ? meshSelection?.ids : splineEdit.ids])
  useEffect(()=>setEditPivot(null),[componentSelectionKey,editor.getDocumentSignal()])
  useEffect(() => {
    if (!pendingSplineResult) return
    if (pendingSplineResult.layerId === selectedLayerId && selectedLayer?.spline) splineEdit.enter(pendingSplineResult.mode, pendingSplineResult.ids)
    setPendingSplineResult(null)
  }, [pendingSplineResult, selectedLayerId, selectedLayer?.spline, splineEdit.enter])
  const frameRate     = scene.composition.frameRate

  // Auto-switch the right-hand dock column to the Particle tab whenever the
  // user selects a particleEmitter layer — saves an extra click. Switching
  // BACK to Properties is left to the user (no auto-revert on deselection).
  //
  // ⚠️ Critical: depend on `dispatchTab` (stable — wrapped in useCallback([])
  // inside the hook), NOT on the wrapping `dock` object. `useDockLayout()`
  // returns a fresh object literal every render, so including `dock` as a
  // dep would re-fire this effect on every tab click: user clicks Properties
  // → layout state updates → dock ref changes → effect re-runs → snaps the
  // tab back to Particle → user can't escape the panel. Bug fix.
  const { dispatchTab } = dock
  useEffect(() => {
    if (selectedLayer?.type === 'particleEmitter') {
      dispatchTab('properties-leaf', 'particles')
    }
  }, [selectedLayer?.id, selectedLayer?.type, dispatchTab])

  // ── Asset cache: loads images/videos referenced in scene.assets ──────────
  const assetCache = useAssetCache(scene.assets, { managed: true, particleFrames: particleSimulation.session, particleRevision: particleSimulation.revision })

  // Active timeline's work area confines playback to a sub-range when set.
  const activeWorkArea = useMemo(() => {
    const tl = scene.timelines.find((t) => t.id === selectedTlId)
    return { inMs: tl?.workAreaInMs, outMs: tl?.workAreaOutMs }
  }, [scene.timelines, selectedTlId])
  const activeKeyRange = useMemo(() => {
    const timeline = scene.timelines.find(item => item.id === selectedTlId)
    return timeline?.playKeyRange ? keyframePlaybackRange(timeline) : null
  }, [scene.timelines, selectedTlId])

  // ── Playback loop ────────────────────────────────────────────────────────
  const {
    currentTimeMs, getCurrentTimeMs, isPlaying, playbackSpeed,
    handlePlayToggle, handlePause, handleSeek, setPlaybackSpeed,
  } = usePlayback({
    maxDuration, wrapAtEnd,
    workAreaInMs: activeWorkArea.inMs,
    workAreaOutMs: activeWorkArea.outMs,
    range: activeKeyRange,
    enabled: displayAvailable,
    restore: { document: layerFocusDocument, timeMs: project2DPlayhead(editor.committedHistory).timeMs },
  })

  const detail = useItemDetail(editor)
  const detailHeaderRef = useInactiveDetailSurface<HTMLElement>(!!detail.session)
  const hideMainDock = !!detail.session || !graphicsOpen
  const panelWindows = useDockPanelWindows('graphics', desktop && !hideMainDock && displayAvailable)
  const gameWorkspace = editor.committedHistory.gameWorkspace
  const [gameBuildOutput, setGameBuildOutput] = useState<GameBuildOutput>()
  const gameDock = useGameDock(desktop && desktopMode === 'game' && displayAvailable, gamePreviewActive,
    !!gameWorkspace?.present?.levels.length)
  const [floatingPanels, setFloatingPanels] = useState<Record<string, { x: number; y: number } | null>>({})
  const [floatingReady, setFloatingReady] = useState(false)
  useEffect(() => {
    if (!desktop) return
    try {
      const ids: unknown = JSON.parse(window.localStorage.getItem('chorono.floating-panels.v1') ?? '[]')
      if (Array.isArray(ids)) setFloatingPanels(Object.fromEntries(ids.filter(id => typeof id === 'string' && id !== 'canvas').map(id => [id, null])))
    } catch { /* The dock retains the original layout if this profile is invalid. */ }
    setFloatingReady(true)
  }, [desktop])
  useEffect(() => {
    if (!desktop || !floatingReady) return
    try { window.localStorage.setItem('chorono.floating-panels.v1', JSON.stringify(Object.keys(floatingPanels))) }
    catch { /* The active workbench still owns these windows. */ }
  }, [desktop, floatingReady, floatingPanels])
  const dismissFloating = (id: string) => setFloatingPanels(current => {
    const next = { ...current }; delete next[id]; return next
  })
  const visibleDock = Object.keys(floatingPanels).reduce((tree, id) => removePanel(tree, id), dockedPanelLayout(dock.layout, panelWindows))
  const floatingPanelDocuments = useMemo(() => panelWindows.openWindows.map(({ body }) => body.ownerDocument), [panelWindows.openWindows])
  const detailBackgroundRef = useInactiveDetailSurface<HTMLDivElement>(hideMainDock)
  const [detailTimeMs, setDetailTimeMs] = useState(0)
  /** Read current committed source before entering; selection and dock stay put. */
  const openItemDetail = useCallback((id: string) => {
    const source = editor.getCommittedScene()
    const standalone = source.projectModelScenes?.some(model => model.id === id)
    if (!standalone && !hasItemDetailEntry(source.layers.find(layer => layer.id === id))) return
    try {
      if (!standalone && (motionKeyEditing || toolMode === 'shape-draw' || toolMode === 'spline-draw')) throw new Error('Finish the current drawing or motion-key tool before opening content.')
      detail.open(id); setDetailTimeMs(currentTimeMs); handlePause()
      return true
    }
    catch (error) { toast.warning('Cannot edit content', { detail: error instanceof Error ? error.message : String(error) }) }
  }, [detail.open, currentTimeMs, handlePause, motionKeyEditing, toolMode, editor.getCommittedScene])

  // ── Autoplay: kick off playback once on first mount if any timeline asks for it.
  // Subsequent scene edits do NOT restart — toggling autoplay later is metadata
  // for the runtime export only. Browser autoplay policy may suppress audio.
  const autoplayedRef = useRef(false)
  useEffect(() => {
    if (autoplayedRef.current) return
    if (scene.timelines.some((t) => t.autoplay)) {
      autoplayedRef.current = true
      handlePlayToggle()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ── Interactive runtime: parameters / events / segments preview ──────────
  // Ephemeral state — never touches scene tree or undo history. Drives the
  // four "Interactive" panels and the canvas's runtime preview overlay.
  const [mcpTimelineIds, setMCPTimelineIds] = useState<string[] | null>(null)
  const playbackScene = useMemo(() => mcpTimelineIds ? { ...scene, timelines: scene.timelines.filter(t => mcpTimelineIds.includes(t.id)), stateMachines: [] } : scene, [scene, mcpTimelineIds])
  const runtime = useInteractiveRuntime(playbackScene, { playbackDriven: isPlaying })
  const mcp = useMCPBridge({ editor, assets: assetCache, selectedTimelineId: selectedTlId, currentTimeMs, isPlaying,
    getLayerSelection: () => layerSelection,
    getLiveFrame: () => frame,
    getDisplayedRig: () => ({ frame, autoKey: isAutoKeyActive(), clock: expressionAuthoringClock, editingBlocked: isPlaying || manualPreview || !!runtime.segmentState }),
    getRuntimeState: () => ({ parameters: Object.fromEntries(runtime.paramValues), stateMachines: Array.from(runtime.smRuntimes.values(), rt => ({id:rt.sm.id,stateId:rt.currentStateId,stateName:rt.currentState?.name,timelineId:rt.activeTimelineId})) }),
    setRuntimeTest: runtime.setSMTestActive,
    selectTimeline, isolateTimelines: setMCPTimelineIds, seek: handleSeek, playToggle: handlePlayToggle, setSpeed: setPlaybackSpeed,
    setParameter: runtime.setParamOverride, dispatchEvent: runtime.dispatchSMEvent,
    getAudioState: () => audioTransport.getState(),
    getAgentHandoff: id => agentHandoffStore.get(id),
  })
  const [pendingAgentHandoff, setPendingAgentHandoff] = useState<{
    intent: 'edit' | 'ask'; context: AgentHandoffContext
  } | null>(null)
  const agentConnection = useRef<MCPConnectionHandle>(null)
  const openAgentConnections = useCallback(() => agentConnection.current?.open(), [])
  const copyAgentHandoff = useCallback(async (context: AgentHandoffContext, intent: AgentHandoffRequest['intent'], detail = '') => {
    try {
      const handoffId = agentHandoffStore.create(context)
      await navigator.clipboard.writeText(buildAgentHandoffPrompt(context, intent, detail, handoffId))
      toast.success('Agent prompt copied', { detail: 'Paste it into your connected agent chat.' })
      return true
    } catch (error) {
      toast.error('Unable to copy agent prompt', { detail: error instanceof Error ? error.message : String(error) })
      return false
    }
  }, [])
  const handleAgentHandoff = useCallback((request: AgentHandoffRequest) => {
    if (!mcp.connected || !mcp.sessionId) {
      toast.warning('MCP bağlantısı gerekli', {
        detail: mcp.enabled
          ? 'Agent → Agent connections veya üst araç çubuğundaki MCP düğmesinden “Connect this editor” seçin.'
          : 'MCP servisini başlatın, ardından Agent → Agent connections veya üst araç çubuğundaki MCP düğmesinden editörü bağlayın.',
      })
      return
    }
    try {
      if (editor.isTransactionActive()) throw new Error('Finish the current edit before copying an agent prompt.')
      const context = captureAgentHandoffContext({
        scene: editor.getScene(), sessionId: mcp.sessionId,
        documentEpoch: editorDocumentEpoch(editor), revision: editor.getRevision(),
        timelineId: selectedTlId || null, timeMs: currentTimeMs, target: request,
      })
      if (request.intent === 'edit' || request.intent === 'ask') setPendingAgentHandoff({ intent: request.intent, context })
      else void copyAgentHandoff(context, request.intent)
    } catch (error) {
      toast.warning('Cannot prepare agent prompt', { detail: error instanceof Error ? error.message : String(error) })
    }
  }, [mcp.connected, mcp.enabled, mcp.sessionId, editor, selectedTlId, currentTimeMs, copyAgentHandoff])

  // Per-frame evaluation: merges timeline + binding + param overrides and
  // dispatches lifecycle / trigger events. Re-runs whenever the playhead or
  // any runtime input changes.
  const expressionAuthoringClock = useMemo(() => (!isPlaying || activeKeyRange) && !manualPreview && selectedTlId && scene.timelines.some(item => item.id === selectedTlId)
    ? { timelineId: selectedTlId, localTimeMs: authoringTime(scene.timelines.find(item => item.id === selectedTlId)!, currentTimeMs) } : null,
    [isPlaying, activeKeyRange, manualPreview, selectedTlId, scene.timelines, currentTimeMs])
  const [rigDragOverrides, setRigDragOverrides] = useState<Map<string, number>>(new Map())
  const frame = useMemo(
    () => renderWorkMonitor.measure('evaluation', () => runtime.evaluateFrame(currentTimeMs, expressionAuthoringClock, rigDragOverrides)),
    // We deliberately include paramValues so slider edits cause a re-eval.
    // One revision includes segment/test playback and queued events while paused.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [scene, playbackScene, currentTimeMs, isPlaying, manualPreview, selectedTlId, runtime.paramValues, runtime.segmentState, runtime.frameRevision, expressionAuthoringClock, rigDragOverrides],
  )

  // Auto-key dispatch helper (BL-41). Returns true if the mode is currently
  // effective. Two modes write keyframes:
  //   • autoKeyMode === 'auto'   → always (paused or playing)
  //   • autoKeyMode === 'record' → only WHEN PLAYBACK IS RUNNING
  //     (mimics 3ds Max / Maya record mode — live performance capture).
  // Manual mode never auto-writes; user must press K or use ◆ buttons.
  const isAutoKeyActive = useCallback((): boolean => {
    const mode = timelineSettings.autoKeyMode
      ?? (timelineSettings.autoKeyframe ? 'auto' : 'manual')
    if (mode === 'auto')   return true
    if (mode === 'record') return isPlaying
    return false
  }, [timelineSettings.autoKeyMode, timelineSettings.autoKeyframe, isPlaying])

  const pivotPicking = usePivotPicking(scene, selectedLayer, currentTimeMs, frame, dispatchCommand,
    editor.isTransactionActive, editor.getDocumentSignal(), isPlaying || manualPreview || !!runtime.segmentState, expressionAuthoringClock, isAutoKeyActive())

  /** Manual transport is local and paused; work-area playback never wraps an edit. */
  const isolatedSelectedIds = useMemo(() => layerIsolation.contentScope
    ? new Set(Array.from(selectedLayerIds).filter(id => layerIsolation.contentScope!.has(id))) : selectedLayerIds,
  [layerIsolation.contentScope, selectedLayerIds])
  const booleanPreview = useBooleanPreview({ scene, selectedIds: isolatedSelectedIds, primary: selectedLayerId, splineEdit,
    timeMs: currentTimeMs, overrides: frame.overrides, documentSignal: editor.getDocumentSignal(),
    dispatch: dispatchCommand, getScene: editor.getScene, isTransactionActive: editor.isTransactionActive, onApplied: id => { splineEdit.exit(); selectLayer(id) },
    disabled: isPlaying || manualPreview || !!runtime.segmentState || !!detail.session || toolMode === 'shape-draw' || toolMode === 'spline-draw' })
  const isolatedPrimaryId = selectedLayerId && (!layerIsolation.contentScope || layerIsolation.contentScope.has(selectedLayerId)) ? selectedLayerId : null
  const splineOutline = useSplineOutline({ scene, controller: splineEdit, timeMs: currentTimeMs, overrides: frame.overrides,
    documentSignal: editor.getDocumentSignal(), getScene: editor.getScene, dispatch: dispatchCommand, isTransactionActive: editor.isTransactionActive,
    disabled: isPlaying || manualPreview || !!runtime.segmentState || !!detail.session || booleanPreview.active || toolMode === 'shape-draw' || toolMode === 'spline-draw' })
  const splineChamfer = useSplineChamfer({ scene, controller: splineEdit, timeMs: currentTimeMs, overrides: frame.overrides,
    documentSignal: editor.getDocumentSignal(), getScene: editor.getScene, dispatch: dispatchCommand, isTransactionActive: editor.isTransactionActive,
    disabled: isPlaying || manualPreview || !!runtime.segmentState || !!detail.session || booleanPreview.active || toolMode === 'shape-draw' || toolMode === 'spline-draw' })
  const splineFillet = useSplineFillet({ scene, controller: splineEdit, timeMs: currentTimeMs, overrides: frame.overrides,
    documentSignal: editor.getDocumentSignal(), getScene: editor.getScene, dispatch: dispatchCommand, isTransactionActive: editor.isTransactionActive,
    disabled: isPlaying || manualPreview || !!runtime.segmentState || !!detail.session || booleanPreview.active || toolMode === 'shape-draw' || toolMode === 'spline-draw' })
  const splineBand = useSplineBand({ scene, controller: splineEdit, timeMs: currentTimeMs, overrides: frame.overrides,
    documentSignal: editor.getDocumentSignal(), getScene: editor.getScene, dispatch: dispatchCommand, isTransactionActive: editor.isTransactionActive,
    disabled: isPlaying || manualPreview || !!runtime.segmentState || !!detail.session || booleanPreview.active || toolMode === 'shape-draw' || toolMode === 'spline-draw' })
  useEffect(() => {
    if (layerIsolation.contentScope) setLayerSelection(previous => retainLayerSelection(previous, layerIsolation.contentScope!))
  }, [layerIsolation.contentScope])
  const [timelineReveal, setTimelineReveal] = useState<TimelineRevealRequest | null>(null)
  useEffect(() => { setTimelineReveal(null) }, [selectedLayerId, selectedLayerIds, selectedTlId, layerFocusDocument])
  /** Reveal the selection without changing membership, playhead or source.
   * Automatic requests wait until the selecting pointer gesture has finished. */
  const showSelectionInTimeline = useCallback(() => {
    if (!selectedTlId) return
    const ids = Array.from(selectedLayerIds.size ? selectedLayerIds : selectedLayerId ? [selectedLayerId] : [])
    if (!ids.length) return
    setTimelineReveal(previous => ({ nonce: (previous?.nonce ?? 0) + 1, timelineId: selectedTlId, layerIds: ids, primaryId: selectedLayerId }))
    dock.dispatchRestorePanel('timeline')
  }, [selectedTlId, selectedLayerId, selectedLayerIds, dock.dispatchRestorePanel])
  useSelectionTimelineReveal({ selectedId: selectedLayerId, selectedIds: selectedLayerIds,
    timelineId: selectedTlId, documentSignal: layerFocusDocument, editor,
    enabled: !detail.session && !manualPreview && !isPlaying, onReveal: showSelectionInTimeline })
  const seekAuthoring = useCallback((ms: number) => { handlePause(); handleSeek(ms) }, [handlePause, handleSeek])
  const timelineAuthoring = useTimelineAuthoring({ scene, editor, timelineId: selectedTlId,
    selectedId: isolatedPrimaryId, selectedIds: isolatedSelectedIds, selectedKeyIds: selectedKfIds, layerScope: layerIsolation.contentScope,
    currentTimeMs, isPlaying, timeBasis: activeKeyRange ? 'local' : 'global', enabled: !manualPreview && !runtime.segmentState, onSeek: seekAuthoring, onActivateTimeline: setSelectedTl })

  // Video properties use the same evaluated frame as the canvas and audio.
  useVideoPlaybackSync({ scene, assetCache, currentTimeMs, isPlaying, playbackSpeed, overrides: frame.overrides })

  const audioTimelineIds = useMemo(() => {
    if (mcpTimelineIds) return mcpTimelineIds
    if (!scene.stateMachines?.length) return undefined
    const owned = new Set(scene.stateMachines.flatMap(machine => machine.states.map(state => state.timelineId)))
    const active = new Set(Array.from(runtime.smRuntimes.values()).map(machine => machine.activeTimelineId))
    return scene.timelines.filter(timeline => !owned.has(timeline.id) || active.has(timeline.id)).map(timeline => timeline.id)
  }, [scene.timelines, scene.stateMachines, mcpTimelineIds, runtime.smRuntimes, frame])
  const audioTransport = useAudioEngine({ scene, currentTimeMs, isPlaying, playbackSpeed,
    overrides: frame.overrides, timelineIds: audioTimelineIds,
    masterVolume: scene.composition.audioMuted ? 0 : scene.composition.audioVolume ?? 1 })
  const normalizeAudio = useCallback(async (layerId: string) => {
    const revision = editor.getRevision()
    try {
      const normalized = await normalizedClipGain(editor.getScene(), layerId)
      if (editor.getRevision() !== revision) throw new Error('Scene changed while measuring audio; try again.')
      dispatchCommand(makePatchAudioClipCmd(layerId, { volume: normalized.volume }))
      if (normalized.warnings.length) toast.warning('Audio normalized', { detail: normalized.warnings.join(' ') })
      else toast.success('Source peak normalized to −1 dBFS')
    } catch (error) { toast.error('Audio normalization failed', { detail: (error as Error).message }) }
  }, [editor, dispatchCommand])

  /** Replace a bulk selection in one React update; keep its preferred primary
   * only if selected. Copy now so callers cannot mutate queued UI state. */
  const replaceLayerSelection = useCallback((ids: Iterable<string>, primaryId?: string | null) => {
    const selected = new Set(ids)
    setLayerSelection(previous => createLayerSelection(selected,
      primaryId === undefined ? previous.primaryId : primaryId))
  }, [])

  const selectArrayRoots = useCallback((ids: readonly string[]) => replaceLayerSelection(ids, ids[0] ?? null), [replaceLayerSelection])
  const arrayAuthoring = useArrayAuthoring({ editor, scene, timeMs: currentTimeMs,
    selectedLayerIds, selectedLayerId, onSelectLayers: selectArrayRoots })

  /** Click replaces selection; Shift-click toggles. Primary and membership
   * change atomically, including when the primary or final member is removed. */
  const selectLayer = useCallback((id: string | null, shiftHeld = false) => {
    if (id == null) setSelectedKfIds(new Set())
    setLayerSelection(previous => id == null ? createLayerSelection([])
      : shiftHeld ? toggleLayerSelection(previous, id) : createLayerSelection([id], id))
  }, [])
  const pickSplineToAttach = useSplineAttachPicking({ layer: selectedLayer, controller: splineEdit,
    getScene: editor.getScene, dispatch: dispatchCommand, timeMs: currentTimeMs, overrides: frame.overrides, onSelectLayer: selectLayer,
    disabled: isPlaying || manualPreview || !!detail.session, isTransactionActive: editor.isTransactionActive,
    warning: message => { if (message) toast.warning('Add Spline', { detail: message }) } })
  const shapeCreation = useShapeCreationTool({ toolMode, setToolMode, onSelect: selectLayer,
    documentSignal: editor.getDocumentSignal(), getScene: editor.getScene })
  useEffect(() => {
    if (manualPreview || runtime.segmentState || isPlaying) shapeCreation.close()
  }, [manualPreview, runtime.segmentState, isPlaying, shapeCreation.close])

  /** Reveal the existing dock tab, respecting a user's moved/collapsed layout. */
  const openSplineTools = useCallback(() => dock.dispatchRestorePanel('geometryEdit', 'properties'), [dock.dispatchRestorePanel])
  const editBooleanOperation = (id: string) => { booleanPreview.openOperation(id); openSplineTools() }
  /** A list context command may target a not-yet-selected spline. Defer mode
   * entry until its controller has adopted that layer; never enter on the old
   * selection or replace its source. Existing selections retain mode ID banks. */
  const enterSplineEditMode = useCallback((id: string, mode: SplineEditMode) => {
    if (isPlaying || manualPreview || detail.session || editor.isTransactionActive()) return
    if (!editor.getScene().layers.some(layer => layer.id === id && layer.spline && !layer.booleanResultFor)) return
    if (splineEdit.layerId === id && selectedLayerIds.size === 1) splineEdit.enter(mode)
    else { selectLayer(id); setPendingSplineResult({ layerId: id, mode, ids: [] }) }
    openSplineTools()
  }, [isPlaying, manualPreview, detail.session, editor.isTransactionActive, editor.getScene, splineEdit.layerId, splineEdit.enter, selectedLayerIds.size, selectLayer, openSplineTools])
  /** Leave source editing and retire tools that borrow the spline session. */
  const exitGeometryEditLevel = () => {
    geometryEdit.exit()
    if (toolMode === 'spline-draw' || toolMode === 'pen') {
      setSplineDrawKind(null)
      setSplineDrawTargetId(null)
      setSplineContinuationPointId(null)
      setToolMode('select')
    }
  }

  /** Digits enter one shared Edit level without changing source or restarting a session. */
  const enterGeometryEditLevel = useCallback((mode: GeometryEditLevel) => {
    if (isPlaying || manualPreview || detail.session || editor.isTransactionActive() || selectedLayerIds.size !== 1) return
    const layer = editor.getScene().layers.find(item => item.id === selectedLayerId)
    if (!layer || !['spline', 'mesh2d'].includes(layer.type) || layer.locked || layer.hidden || layer.frozen || layer.instanceOf) return
    setToolMode('select'); geometryEdit.enter(mode); openSplineTools()
  }, [isPlaying, manualPreview, detail.session, editor, selectedLayerIds.size, selectedLayerId, setToolMode, geometryEdit.enter, openSplineTools])
  useEffect(() => {
    if (selectedLayer?.spline && !isPlaying && !manualPreview && !detail.session) openSplineTools()
  }, [selectedLayer?.id, splineEdit.active, isPlaying, manualPreview, !!detail.session, openSplineTools])

  // External edits, undo and document replacement can remove selected layers.
  // Keep surviving members instead of clearing the whole selection.
  useEffect(() => {
    const valid = new Set(scene.layers.map(layer => layer.id))
    setLayerSelection(previous => retainLayerSelection(previous, valid))
  }, [scene.layers])

  // ── Universal import pipeline (BL-04–06) ─────────────────────────────────
  // Routes any File through ImportManager → atomic command → dispatch.
  // All media/document pickers below use this document-scoped pipeline.
  const {
    importFile: importAnyFile, importProjectModel, importProjectSceneAsset, importProjectImage, reimportProjectAsset, importPaintImage,
    openScene: openSceneFile,
    importCompositionFile,
    importFiles: importAnyFiles,
    importUrl: importAnyUrl,
    importFromClipboard: importAnyClipboard,
    importSpriteSheet,
    preview: previewImport,
    activeCount: importActiveCount, settlingCount: importSettlingCount,
    label: importLabel, progress: importProgress, cancel: cancelImports,
  } = useImport({
    dispatchCommand, getDocumentSignal: editor.getDocumentSignal, getScene: editor.getScene,
    allowCompositionModels: !desktop,
    canWriteProjectAssets: () => !detail.session && !textureEditing && !gamePreviewActive && !editor.isTransactionActive(),
    selectedTimelineId: selectedTlId, currentTimeMs,
    onSelectLayer: (id) => selectLayer(id),
    onSelectTimeline: setSelectedTl,
  })

  /** Reuse the document-scoped model importer. A completed model can only
   * open a draft while its document and 3D workspace are still active. */
  const openDesktopModel = async (file: File, sceneName?: string, gameFolder?: string) => {
    const documentSignal = editor.getDocumentSignal()
    const imported = await importProjectModel(file, sceneName)
    const model = imported?.layers.find(layer => layer.type === 'model3d')
    if (!model || documentSignal.aborted) return
    placeGameLibrarySource('model', model.id, gameFolder)
    if (desktopModeRef.current === '3d') openItemDetail(model.id)
  }

  /** Sample the outgoing scene before switching modes, replacing its history
   * or serializing the folder. Keep thumbnail rendering off the playback loop. */
  const captureGraphics = useCallback(() => {
    if (!desktop || !graphicsOpen || detail.session || !displayAvailable || editor.isTransactionActive()) return
    const history = editor.getCommittedHistory()
    previews.remember('2d', history.workspace2D?.activeId ?? 'main',
      captureGraphicsViewport(history.present, currentTimeMs, assetCache, frame))
  }, [desktop, graphicsOpen, detail.session, displayAvailable, editor.isTransactionActive, editor.getCommittedHistory,
    previews.remember, currentTimeMs, assetCache, frame])

  useEffect(() => {
    if (!desktop || !graphicsOpen || isPlaying) return
    const timer = window.setTimeout(captureGraphics, 500)
    return () => window.clearTimeout(timer)
  }, [desktop, graphicsOpen, isPlaying, editor.committedScene, captureGraphics])

  /** Navigate without replacing the source, selection or Undo history.
   * A live draft or transaction retains ownership until it is closed. */
  const changeDesktopWorkspace = (entry: DesktopWorkspaceEntry, captureOutgoing = true, closedTextureDraft = false) => {
    if (detail.session || textureEditing && !closedTextureDraft || editor.isTransactionActive()) return
    if (entry === 'game' && !modeRegistry.has('game-engine')) return
    if (entry === 'home') { showProjectCenter(); return }
    const mode = entry === 'graphics' ? '2d' : entry
    if (desktopModeRef.current === mode) return
    if (captureOutgoing) captureGraphics()
    handlePause()
    runtime.stopSegment()
    setManualPreview(false)
    setFullscreenCanvas(false)
    setShowProjectDrawer(false)
    setTextureWorkspace(null)
    desktopModeRef.current = mode
    setDesktopMode(mode)
    editorAnalytics.workspace(mode)
  }

  const [importUrlDocument, setImportUrlDocument] = useState<AbortSignal | null>(null)
  // Single-file imports show a preflight preview before committing.
  const [pendingImport, setPendingImport] = useState<{ file: File; preflight: ImportPreflight; document: AbortSignal } | null>(null)
  // Sprite-sheet import: an image awaiting grid configuration.
  const [pendingSprite, setPendingSprite] = useState<{ file: File; document: AbortSignal } | null>(null)
  const importDocument = editor.getDocumentSignal()
  const [gameModelEdit, setGameModelEdit] = useState<{ document: AbortSignal; link: GameModelLink }>()
  const activeGameModelEdit = gameModelEdit?.document === importDocument ? gameModelEdit.link : undefined
  useEffect(() => {
    if (!gameModelEdit || detail.session) return
    setGameModelEdit(undefined)
    if (activeGameModelEdit && !gameModelEdit.document.aborted) changeDesktopWorkspace('game', false)
  }, [gameModelEdit, activeGameModelEdit, detail.session, changeDesktopWorkspace])
  const activeTexture = textureWorkspace?.document === importDocument ? textureWorkspace : null

  /** Open the source in the current document, using the desktop workspace
   * when available and the existing overlay in the browser. */
  const openProjectTexture = (asset?: TextureSourceAsset, target?: LayerTextureTarget | string) => {
    if (detail.session || textureEditing || editor.isTransactionActive()) return
    if (desktop) changeDesktopWorkspace('texture')
    else handlePause()
    setShowProjectDrawer(false)
    setTextureWorkspace({ asset, document: editor.getDocumentSignal(),
      layerTarget: typeof target === 'object' ? target : undefined,
      meshTexture: typeof target === 'string' && asset?.type === 'image' ? { layerId: target, expectedAssetId: asset.id } : undefined,
    })
  }
  /** Open a scene layer's current static asset or a configured new image
   * draft. Document scope and commits belong to the Texture workspace. */
  const openLayerTexture = (layerId: string, create = false): boolean => {
    if (detail.session || textureEditing || editor.isTransactionActive()) return false
    const source = editor.getCommittedScene()
    const layer = source.layers.find(item => item.id === layerId)
    if (!layer || !canAssignLayerImage(layer)) return false
    const asset = create ? undefined : source.assets.find(item => item.id === assignedLayerImageId(layer) && item.type === 'image')
    if (!create && !asset) return false
    if (asset && (!asset.width || !asset.height)) {
      const loaded = assetCache.get(asset.id)
      if (!(loaded instanceof HTMLImageElement) || !loaded.naturalWidth || !loaded.naturalHeight) {
        toast.warning('Image size is not available yet')
        return true
      }
      selectLayer(layerId)
      openProjectTexture({ ...asset, width: loaded.naturalWidth, height: loaded.naturalHeight }, {
        id: layer.id, name: layer.name, width: loaded.naturalWidth, height: loaded.naturalHeight,
      })
      return true
    }
    const size = layerImageSize(layer)
    const limit = IMAGE_DOCUMENT_LIMITS.dimension
    const width = Math.min(limit, Math.max(1, Math.round(size?.width ?? 512)))
    const height = Math.min(limit, Math.max(1, Math.round(size?.height ?? 512)))
    selectLayer(layerId)
    openProjectTexture(asset, { id: layer.id, name: layer.name, width, height })
    return true
  }

  const imageActions: LayerImageActionHandlers = {
    assign(layerId, assetId) {
      if (detail.session || textureEditing || editor.isTransactionActive()) return
      try {
        const layer = editor.getCommittedScene().layers.find(item => item.id === layerId)
        if (layer && assignedLayerImageId(layer) !== assetId) dispatchCommand(makeAssignLayerImageCmd(layerId, assetId))
        selectLayer(layerId)
      } catch (error) { toast.warning('Could not assign image', { detail: (error as Error).message }) }
    },
    importFile(layerId, file) { void importPaintImage(file, layerId) },
    create(layerId) { openLayerTexture(layerId, true) },
    edit(layerId) { openLayerTexture(layerId) },
  }

  const previewRequest = useRef(0)
  useEffect(() => {
    setPendingImport(value => value?.document === importDocument ? value : null)
    setPendingSprite(value => value?.document === importDocument ? value : null)
    setImportUrlDocument(value => value === importDocument ? value : null)
  }, [importDocument])

  const openSpriteSheetPicker = useCallback(() => {
    openDocumentFilePicker({ accept: 'image/png,image/jpeg,image/webp', getDocumentSignal: editor.getDocumentSignal,
      onFiles: files => setPendingSprite({ file: files[0], document: editor.getDocumentSignal() }) })
  }, [editor.getDocumentSignal])

  const handleImportFiles = useCallback(async (files: FileList | File[]) => {
    const scope = editor.getDocumentSignal(), request = ++previewRequest.current
    setPendingImport(null)
    const list = Array.from(files)
    if (list.length === 1) {
      const preflight = await previewImport(list[0])
      if (preflight && request === previewRequest.current && !scope.aborted && editor.getDocumentSignal() === scope) {
        setPendingImport({ file: list[0], preflight, document: scope })
      }
      return
    }
    void importAnyFiles(list)
  }, [previewImport, importAnyFiles, editor.getDocumentSignal])

  // Programmatic file picker for the File menu "Import File…" entry.
  const openImportPicker = useCallback(() => {
    openDocumentFilePicker({ accept: desktop ? COMPOSITION_IMPORT_ACCEPT : IMPORT_ACCEPT, multiple: true, getDocumentSignal: editor.getDocumentSignal,
      onFiles: files => { void handleImportFiles(files) } })
  }, [desktop, handleImportFiles, editor.getDocumentSignal])

  /** Arm a captured target intent without source writes. Add in edit appends;
   * Continue additionally pins one endpoint. Selection changes cannot redirect
   * an in-progress gesture into a different spline. */
  const armSplineDrawing = useCallback((kind: SplinePrimitiveKind, targetId: string | null, endpointId?: string) => {
    if (editor.isTransactionActive()) return
    shapeCreation.close(); setManualPreview(false); runtime.stopSegment(); handlePause()
    setSplineDrawTargetId(targetId); setSplineContinuationPointId(endpointId ?? null)
    setSplineDrawKind(kind); setToolMode('spline-draw')
    if (kind === 'line') openSplineTools()
  }, [editor.isTransactionActive, shapeCreation.close, runtime.stopSegment, handlePause, setToolMode, openSplineTools])

  // ── Layer commands ───────────────────────────────────────────────────────
  /** Activate native creation from registry defaults, or use the layer's
   * dedicated insertion workflow. Native shapes exit runtime Preview/playback
   * without modifying existing source and return true to keep the palette open.
   * Shape gestures own insertion/undo; choosing a tool alone writes no history. */
  const addLayer = useCallback((kind: string, origin?: { x: number; y: number }) => {
    if (editor.isTransactionActive()) return
    if (kind === 'empty3dScene') { void importAnyFile(createEmptyModelFile()); return }
    arrayAuthoring.close()
    setPathPickMode(null)
    // BL-73 — Spline primitives are mouse-drawn, not instantly placed. Clicking
    // one enters draw mode; the canvas handles the create/append gesture.
    const splineKind = SPLINE_MENU_TO_KIND[kind]
    if (splineKind) {
      selectLayer(null)
      armSplineDrawing(splineKind, null)
      return
    }

    const def = layerRegistry.get(kind)
    if (!def) {
      console.warn(`addLayer: unknown layer kind "${kind}"`)
      return
    }
    const l = def.createDefault()
    // Both menus arm the same tool without source/history writes. A context
    // origin is a visual reference; actual pointer-down starts the gesture.
    if (shapeCreation.choose(kind, l, () => def.createDefault(), origin)) {
      setManualPreview(false)
      runtime.stopSegment()
      handlePause()
      setSplineDrawKind(null)
      return true
    }
    shapeCreation.close()
    dispatchCommand(makeAddLayerCmd(l))
    selectLayer(l.id)
    if (kind === 'text') setTextEditRequestId(l.id)
    // BL-66: paths start empty — auto-switch to Pen tool so the next click
    // on the canvas places the first anchor.
    if (kind === 'bezierPath' || kind === 'motionPath') {
      setToolMode('pen')
    }
  }, [dispatchCommand, selectLayer, editor.isTransactionActive, arrayAuthoring.close, handlePause,
    shapeCreation.choose, shapeCreation.close, runtime.stopSegment, importAnyFile])

  // BL-73 Sprint 6 — Convert a text layer into editable spline glyph outlines.
  // Async: lazily fetches + parses the font (opentype.js) before building the
  // granular spline data, then adds it as a new spline layer at the text's pos.
  const convertTextToSpline = useCallback(async () => {
    const layer = scene.layers.find((l) => l.id === selectedLayerId)
    if (layer?.type !== 'text' || !layer.text?.value) return
    const document=editor.getDocumentSignal()
    try {
      const data = await textToSplineData(layer.text.value, layer.text.fontSize ?? 48,undefined,{signal:document})
      if(document.aborted)return
      if (!data) { toast.info('No drawable glyphs to convert'); return }
      const splineLayer = newSplineLayerFromData(data, {
        name: `${layer.name} Outlines`,
        x: layer.transform.x,
        y: layer.transform.y,
      })
      dispatchCommand(makeAddLayerCmd(splineLayer))
      selectLayer(splineLayer.id)
    } catch (err) {
      if(document.aborted)return
      toast.error('Text → Spline failed: ' + (err as Error).message)
    }
  }, [scene.layers, selectedLayerId, dispatchCommand, selectLayer,editor.getDocumentSignal])

  /** Native static geometry conversion, shared by the multi-selection context
   * menu and Edit dock. Admission preserves existing drivers/references. */
  const convertSelectedGeometry = useCallback((target: ConversionTarget) => {
    try {
      if (isPlaying || manualPreview || detail.session || editor.isTransactionActive()) throw new Error('Finish playback or the current edit before converting.')
      const ids = Array.from(isolatedSelectedIds.size ? isolatedSelectedIds : selectedLayerId ? [selectedLayerId] : [])
      const plan = prepareGeometryConversion(editor.getScene(), ids, target)
      dispatchCommand(plan.command); selectLayer(plan.layerId); splineEdit.clear(); openSplineTools()
    } catch (cause) { toast.error(cause instanceof Error ? cause.message : 'Geometry conversion failed') }
  }, [editor, isolatedSelectedIds, selectedLayerId, dispatchCommand, selectLayer, splineEdit.clear, openSplineTools, isPlaying, manualPreview, detail.session])

  /** Create a separate, source-linked Mesh2D from the selected closed spline. */
  const createMesh2DFromSpline = useCallback(() => {
    const source = scene.layers.find(layer => layer.id === selectedLayerId)
    if (source?.type !== 'spline' || !source.spline) return
    try {
      const mesh = newSplineBoundaryMesh2DLayer(source)
      dispatchCommand(makeAddLayerCmd(mesh))
      selectLayer(mesh.id)
      toast.success(`Created "${mesh.name}" — source spline was preserved`)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Spline could not be converted to Mesh2D')
    }
  }, [scene.layers, selectedLayerId, dispatchCommand, selectLayer])

  /** Create a separate, source-linked Mesh2D from a supported closed shape. */
  const createMesh2DFromShape = useCallback(() => {
    const source = scene.layers.find(layer => layer.id === selectedLayerId)
    if (!source || !canCreateShapeBoundaryMesh2D(source)) return
    try {
      const mesh = newShapeBoundaryMesh2DLayer(source)
      dispatchCommand(makeAddLayerCmd(mesh))
      selectLayer(mesh.id)
      toast.success(`Created "${mesh.name}" — source shape was preserved`)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'Shape could not be converted to Mesh2D')
    }
  }, [scene.layers, selectedLayerId, dispatchCommand, selectLayer])

  /** Bind the picked path and seed only the active timeline's empty channel. */
  const assignMotionPathToLayer = useCallback((targetLayerId: string, pathLayerId: string) => {
    if (editor.isTransactionActive()) return
    const current = editor.getScene()
    const timelineId = current.timelines.find(timeline => timeline.id === selectedTlId)?.id
    try { dispatchCommand(makeAssignMotionPathCmd(current, targetLayerId, pathLayerId, { timelineId, seedIfEmpty: true })) }
    catch (error) { toast.error(error instanceof Error ? error.message : String(error)) }
  }, [editor.getScene, editor.isTransactionActive, selectedTlId, dispatchCommand])

  // ── Media import — routed through the universal pipeline (BL-05/BL-10) ─────
  // Image/Video/Audio handlers probe dimensions + duration, create an asset
  // (with storage/metadata) + a layer, and commit as one atomic undo step.
  // The asset cache hook revokes blob URLs when assets leave the scene.
  const addImageLayerFromFile = useCallback((file: File) => { void importAnyFile(file) }, [importAnyFile])
  const addVideoLayerFromFile = useCallback((file: File) => { void importAnyFile(file) }, [importAnyFile])
  const addAudioLayerFromFile = useCallback((file: File) => { void importAnyFile(file) }, [importAnyFile])

  // ── SVG Import — routed through the universal import pipeline (BL-06) ──────
  // SvgDocumentHandler wraps the same SvgImporter as before, but now also
  // registers an SVG asset in the library and wraps everything in one atomic
  // undo step. Reporting + toasts are handled inside useImport.
  const importSvgFile = useCallback(async (file: File) => {
    await importAnyFile(file)
  }, [importAnyFile])

  /** Right-click Add uses the same creation tool and guarded media import as Layers. */
  const addContextItem = useCallback((kind: string, origin?: { x: number; y: number }) => {
    if (kind === 'empty3dScene') { addLayer(kind, origin); return }
    activateAddLayerItem(kind, { onAdd: kind => addLayer(kind, origin), getDocumentSignal: editor.getDocumentSignal,
      onAddImage: addImageLayerFromFile, onAddVideo: addVideoLayerFromFile, onAddAudio: addAudioLayerFromFile,
      onImportSvg: importSvgFile, onImportModel: file => { void importAnyFile(file) } })
  }, [addLayer, editor.getDocumentSignal, addImageLayerFromFile, addVideoLayerFromFile, addAudioLayerFromFile, importSvgFile, importAnyFile])

  const clipboardLayersRef = useRef<Layer[]>([])
  const keepValidLayerSelection = useCallback((valid: ReadonlySet<string>) => {
    setLayerSelection(previous => retainLayerSelection(previous, valid))
  }, [])
  const { request: deleteLayers, pending: linkedMediaDeletion, resolve: resolveLinkedMediaDeletion, cancel: cancelLinkedMediaDeletion } =
    useLayerDeletion(editor, desktop, clipboardLayersRef, keepValidLayerSelection)
  const deleteLayer = useCallback((id: string) => deleteLayers([id]), [deleteLayers])
  const deleteSelectedLayers = useCallback(() => {
    deleteLayers(Array.from(selectedLayerIds.size ? selectedLayerIds : selectedLayerId ? [selectedLayerId] : []))
  }, [deleteLayers, selectedLayerIds, selectedLayerId])

  // Which panel last received a pointer-down. Lets the global Delete shortcut
  // act in-context: in the timeline it strips the layer's animation, elsewhere
  // (canvas / layer list) it deletes the layer itself.
  const activePanelRef = useRef<EditorPanel>('canvas')
  useEffect(() => {
    const updatePanel = (e: Event) => {
      const panel = (e.target as HTMLElement | null)?.closest?.<HTMLElement>('[data-panel]')?.dataset.panel
      activePanelRef.current = panelFromAttribute(panel, activePanelRef.current)
    }
    const documents = [document, ...floatingPanelDocuments]
    for (const doc of documents) {
      doc.addEventListener('pointerdown', updatePanel, true)
      doc.addEventListener('focusin', updatePanel, true)
    }
    return () => {
      for (const doc of documents) {
        doc.removeEventListener('pointerdown', updatePanel, true)
        doc.removeEventListener('focusin', updatePanel, true)
      }
    }
  }, [floatingPanelDocuments])

  // Maps the last-focused panel to a shortcut context so the same key can do
  // different things in the canvas vs the timeline (e.g. S = Solo selection on the
  // canvas, Show Scale track in the timeline). Stable identity (reads a ref).
  const getShortcutContext = useCallback(
    (): ShortcutContext => shortcutContextForPanel(activePanelRef.current),
    [],
  )

  // Remove every track of a layer on the selected timeline WITHOUT deleting the
  // layer — the timeline-focused Delete behaviour ("clear animation, keep the
  // object"). Single undo step.
  const deleteLayerAnimation = useCallback((layerId: string) => {
    const tl = scene.timelines.find((t) => t.id === selectedTlId)
    if (!tl) return
    const removed = tl.tracks.filter((t) => t.target.startsWith(`layers.${layerId}.`))
    if (removed.length === 0) return
    const removedTargets = new Set(removed.map((t) => t.target))
    dispatchCommand({
      label: 'Delete Layer Animation',
      execute: (s) => ({
        ...s,
        timelines: s.timelines.map((t) =>
          t.id !== selectedTlId ? t
            : { ...t, tracks: t.tracks.filter((tr) => !removedTargets.has(tr.target)) }),
      }),
      undo: (s) => ({
        ...s,
        timelines: s.timelines.map((t) =>
          t.id !== selectedTlId ? t : { ...t, tracks: [...t.tracks, ...removed] }),
      }),
    })
  }, [scene.timelines, selectedTlId, dispatchCommand])

  const toggleLayerFlag = useCallback((id: string, field: 'locked' | 'hidden' | 'solo' | 'pinned') => {
    if (field === 'solo') {
      const ids = selectedLayerIds.has(id) ? selectedLayerIds : [id]
      const command = makeSelectionSoloCmd(editor.getScene(), ids)
      if (command) dispatchCommand(command)
      return
    }
    dispatchCommand(makeToggleLayerCmd(id, field))
  }, [dispatchCommand, editor.getScene, selectedLayerIds])

  const reorderLayer = useCallback((from: number, to: number) => {
    if (from === to) return
    const layer = scene.layers[from]
    if (!layer) return
    dispatchCommand(makeMoveLayerCmd(layer.id, from, to))
  }, [scene.layers, dispatchCommand])

  // ── Drag-drop hierarchy ops ─────────────────────────────────
  // Drop ABOVE / BELOW a row reorders within the same parent (or moves to
  // root). Drop INTO a row groups the dragged layer with the target — if
  // the target is already a group, the dragged layer becomes its child; if
  // it's a leaf, both are wrapped in a fresh group.
  const moveLayerInTree = useCallback((
    draggedId:   string,
    newParentId: string | undefined,
    toIndex:     number,
  ) => {
    try {
      const command = makeMoveLayerInTreeCmd(editor.getScene(), draggedId, newParentId, toIndex)
      if (command) dispatchCommand(command)
    } catch (error) { toast.error('Cannot move layer', { detail: (error as Error).message }) }
  }, [editor.getScene, dispatchCommand])

  const groupLayersByDrop = useCallback(async (draggedId: string, targetId: string) => {
    if (draggedId === targetId) return
    const target = scene.layers.find(l => l.id === targetId)
    if (!target) return

    if (target.type === 'group') {
      // Drop INTO an existing group → just re-parent the dragged layer as
      // a child of that group. Insert at the top of the group (front of
      // render order for its siblings).
      const targetIdx = scene.layers.findIndex(l => l.id === targetId)
      // Find the index AFTER the group header and BEFORE its first child
      // (so the dragged layer renders on top of existing group members).
      const insertAt = targetIdx + 1
      moveLayerInTree(draggedId, target.id, insertAt)
      return
    }

    // Identity grouping preserves sibling animation; other parents need conversion.
    try {
      const command = makeGroupSiblingLayersCmd(editor.getScene(), [draggedId, targetId], { timeMs: currentTimeMs, overrides: frame.overrides })
      if (command) { dispatchCommand(command); selectLayer(command.groupId) }
    } catch (error) { toast.error('Cannot group layers', { detail: (error as Error).message }) }
  }, [scene.layers, editor.getScene, dispatchCommand, moveLayerInTree, selectLayer, currentTimeMs, frame.overrides])

  /**
   * Stagger: apply the same preset to every selected layer, offsetting each
   * subsequent layer's start time by `stepMs`. Preserves the order in which
   * the layers appear in the scene (back→front).
   */
  const applyStaggeredPreset = useCallback((presetId: string, stepMs = 80) => {
    const preset = ANIMATION_PRESETS.find((p) => p.id === presetId)
    if (!preset) return
    const ordered = scene.layers.filter((l) => selectedLayerIds.has(l.id))
    if (ordered.length === 0) return
    ordered.forEach((layer, i) => {
      dispatchCommand(preset.apply({
        layer, timelineId: selectedTlId,
        startMs: currentTimeMs + i * stepMs,
      }))
    })
  }, [scene.layers, selectedLayerIds, selectedTlId, currentTimeMs, dispatchCommand])

  /** One editor entry point for Duplicate, quick clone and modal clone.
   * Commands resolve current source IDs, normalize selected roots and preserve
   * every relevant timeline. Selection updates only after a successful dispatch. */
  const duplicatePatternRef = useRef<{ x: number; y: number } | null>(null)
  const rememberDuplicatePattern = useCallback((offset: { x: number; y: number }) => {
    if (Number.isFinite(offset.x) && Number.isFinite(offset.y)
        && (Math.abs(offset.x) > 0.001 || Math.abs(offset.y) > 0.001)) {
      duplicatePatternRef.current = { x: offset.x, y: offset.y }
    }
  }, [])

  const cloneSourceIds = useCallback((sourceIds: readonly string[], params: {
    count?: number; offsetX?: number; offsetY?: number; duplicateAnimation?: boolean
    mode?: import('@/lib/clone/CloneTypes').CloneMode
  } = {}): boolean => {
    if (!sourceIds.length) return false
    try {
      const source = editor.getScene()
      const plan = prepareCloneForest(source, { sourceIds, count: params.count ?? 1,
        mode: params.mode ?? 'copy', duplicateAnimation: params.duplicateAnimation ?? true })
      const cmd = plan.atOffsets(Object.fromEntries(plan.sourceRootIds.map(id =>
        [id, { x: params.offsetX ?? 20, y: params.offsetY ?? 20 }])))
      dispatchCommand(cmd)
      replaceLayerSelection(cmd.result.suggestedSelection, cmd.result.suggestedSelection[0])
      if (cmd.diagnostics.length) toast.info('Clone completed', { detail: cmd.diagnostics.join(' ') })
      return true
    } catch (error) {
      toast.warning('Cannot clone selection', { detail: error instanceof Error ? error.message : String(error) })
      return false
    }
  }, [editor, dispatchCommand, replaceLayerSelection])
  const selectedCloneIds = useCallback(() => selectedLayerIds.size
    ? Array.from(selectedLayerIds) : selectedLayerId ? [selectedLayerId] : [], [selectedLayerIds, selectedLayerId])
  const duplicateSelectedLayer = useCallback(() => {
    const pattern = duplicatePatternRef.current ?? { x: 20, y: 20 }
    cloneSourceIds(selectedCloneIds(), { offsetX: pattern.x, offsetY: pattern.y })
  }, [cloneSourceIds, selectedCloneIds])

  // ── BL-59 — Clone & Array System ──────────────────────────────────────────
  //
  // Three entry points:
  //   • cloneQuick     — one new layer, default offset, no modal. Acts like
  //                       a richer "Duplicate" that also copies animation.
  //   • openCloneModal — opens CloneModal for count + offset + anim toggle.
  //   • openArrayModal — opens ArrayModal (Linear/Grid/Radial).
  //
  // Duplicate/Clone and Array preserve all relevant source timelines. The
  // active-timeline helper remains for the separate Clone & Align workflow.

  const getActiveTimeline = useCallback(() => {
    return scene.timelines.find((tl) => tl.id === selectedTlId) ?? null
  }, [scene.timelines, selectedTlId])

  const sourceHasAnimation = useCallback((source: Layer, allTimelines = false): boolean => {
    const ids = new LayerIndex(scene.layers).subtreeIds([source.id])
    const timelines = allTimelines ? scene.timelines : scene.timelines.filter(timeline => timeline.id === selectedTlId)
    return timelines.some(timeline => timeline.tracks.some(track =>
      Array.from(ids).some(id => targetsLayer(track.target, id))))
  }, [scene.layers, scene.timelines, selectedTlId])

  const cloneQuick = duplicateSelectedLayer

  const openCloneModal = useCallback(() => {
    if (!selectedLayerId) return
    const source = scene.layers.find((l) => l.id === selectedLayerId)
    if (!source) return
    setCloneModalSource(source)
    setCloneModalIds(selectedCloneIds())
    setCloneModalScene(editor.getScene())
  }, [selectedLayerId, scene.layers, selectedCloneIds, editor])

  /** All Array entry points open the same pinned multi-root editing session. */
  const openArrayModal = useCallback((pattern?: 'path' | 'grid' | 'mirror') => {
    if (!arrayAuthoring.open(pattern)) return
    shapeCreation.close()
  }, [arrayAuthoring.open, shapeCreation.close])

  const handleCloneApply = useCallback((params: {
    count: number
    offsetX: number
    offsetY: number
    duplicateAnimation: boolean
    mode: import('@/lib/clone/CloneTypes').CloneMode
  }) => {
    if (!cloneModalSource) return false
    const current = editor.getScene().layers.find(layer => layer.id === cloneModalSource.id)
    if (current !== cloneModalSource || editor.getScene() !== cloneModalScene) {
      toast.warning('Clone source changed', { detail: 'Close the dialog and open it again against the current scene.' })
      return false
    }
    return cloneSourceIds(cloneModalIds, params)
  }, [cloneModalSource, cloneModalIds, cloneModalScene, editor, cloneSourceIds])

  // ── In-memory layer clipboard (cut / copy / paste from right-click menu) ──
  const [hasClipboard, setHasClipboard]   = useState(false)

  const copySelectedLayers = useCallback(() => {
    const ids = selectedLayerIds.size > 0
      ? Array.from(selectedLayerIds)
      : (selectedLayerId ? [selectedLayerId] : [])
    if (ids.length === 0) return
    // Deep clone via cloneLayerForDuplicate so paste produces fresh IDs each time.
    clipboardLayersRef.current = ids
      .map((id) => scene.layers.find((l) => l.id === id))
      .filter((l): l is Layer => !!l)
    setHasClipboard(clipboardLayersRef.current.length > 0)
  }, [scene.layers, selectedLayerIds, selectedLayerId])

  const cutSelectedLayers = useCallback(() => {
    copySelectedLayers()
    const ids = selectedLayerIds.size > 0
      ? Array.from(selectedLayerIds)
      : (selectedLayerId ? [selectedLayerId] : [])
    deleteLayers(ids, true)
  }, [copySelectedLayers, selectedLayerIds, selectedLayerId, deleteLayers])

  const pasteLayers = useCallback(() => {
    const src = clipboardLayersRef.current
    if (src.length === 0) return
    let lastId: string | null = null
    for (const orig of src) {
      const next = cloneLayerForDuplicate(orig)
      next.transform = { ...next.transform, x: next.transform.x + 20, y: next.transform.y + 20 }
      dispatchCommand(makeDuplicateLayerCmd(orig, next))
      lastId = next.id
    }
    if (lastId) selectLayer(lastId)
  }, [dispatchCommand, selectLayer])

  // ── Align selected layers to the shared bounding box edge ─────────────────
  // Updates every selected layer in a single dispatch via composite command so
  // undo restores all positions in one step. Anchor offset isn't touched —
  // only `transform.x` / `transform.y` so already-animated rigs keep working.
  const alignSelected = useCallback((edge:
    'left' | 'centerX' | 'right' | 'top' | 'middle' | 'bottom',
  ) => {
    const ids = selectedLayerIds.size > 1
      ? Array.from(selectedLayerIds)
      : []
    if (ids.length < 2) return
    const targets = ids
      .map((id) => scene.layers.find((l) => l.id === id))
      .filter((l): l is Layer => !!l)
    // Pre-compute each layer's bounding box (top-left in scene coords).
    const boxes = targets.map((l) => {
      const w = l.size?.width  ?? (l.text?.fontSize ? 120 : 80)
      const h = l.size?.height ?? (l.text?.fontSize ?? 24)
      return { l, x: l.transform.x, y: l.transform.y, w, h }
    })
    const minX = Math.min(...boxes.map((b) => b.x))
    const maxX = Math.max(...boxes.map((b) => b.x + b.w))
    const minY = Math.min(...boxes.map((b) => b.y))
    const maxY = Math.max(...boxes.map((b) => b.y + b.h))
    const cx = (minX + maxX) / 2
    const cy = (minY + maxY) / 2
    // Dispatch one command per layer — history's batch system collapses them
    // into a single undo group already; doing this in a tight loop keeps the
    // code small without growing the command surface.
    for (const b of boxes) {
      const nx =
        edge === 'left'    ? minX           :
        edge === 'right'   ? maxX - b.w     :
        edge === 'centerX' ? cx - b.w / 2   : b.x
      const ny =
        edge === 'top'     ? minY           :
        edge === 'bottom'  ? maxY - b.h     :
        edge === 'middle'  ? cy - b.h / 2   : b.y
      if (nx === b.x && ny === b.y) continue
      const next = { ...b.l, transform: { ...b.l.transform, x: nx, y: ny } }
      dispatchCommand(makeUpdateLayerCmd(b.l.id, next, b.l))
    }
  }, [scene.layers, selectedLayerIds, dispatchCommand])

  // Snapshot any animatable properties that changed between prev → next.
  // Called after a Layer property mutation when auto-key is active.
  const autoKeyChangedProps = useCallback((prev: Layer, next: Layer) => {
    if (!selectedTlId) return
    const candidates: string[] = [
      'opacity',
      'transform.x', 'transform.y',
      'transform.scaleX', 'transform.scaleY',
      'transform.rotationDeg',
      'text.fontSize', 'text.letterSpacing', 'text.lineHeight',
    ]
    const changed = candidates.filter((p) => {
      const a = readNumber(prev, p), b = readNumber(next, p)
      return a !== b && typeof b === 'number'
    })
    if (changed.length === 0) return

    // Auto/REC mode keys every changed property. Manual mode keys ONLY the
    // properties that already have a keyframe: a keyframed value is what the
    // canvas renders, so without re-keying it the layer snaps back to its
    // keyframed position on mouse-up. Properties with no track stay a plain
    // base-value edit — manual mode still never CREATES new keyframes.
    let toKey = changed
    if (!isAutoKeyActive()) {
      const tl = scene.timelines.find((t) => t.id === selectedTlId)
      if (!tl) return
      toKey = changed.filter((p) =>
        tl.tracks.some((t) => t.target === `layers.${next.id}.${p}` && t.keyframes.length > 0),
      )
    }
    if (toKey.length === 0) return
    dispatchCommand(makeKeyframeLayerSnapshotCmd(selectedTlId, next, timelineAuthoring.localTimeMs, toKey))
  }, [selectedTlId, timelineAuthoring.localTimeMs, dispatchCommand, isAutoKeyActive, scene.timelines])

  const viewportKeyTimeMs = selectedTlId ? timelineAuthoring.localTimeMs : currentTimeMs
  const recordingViewport = timelineSettings.autoKeyMode === 'record' && isPlaying && !manualPreview && !runtime.segmentState

  /** Compose viewport keys with its source-layer commands in one transaction.
   * Read the synchronous current scene so a fast final pointer sample never
   * keys a stale React render; unchanged animated channels remain untouched. */
  const viewportKeyCommands = useCallback((changes: readonly ViewportLayerChange[]) =>
    buildViewportKeyframeCommands(editor.getScene(), changes, {
      timelineId: selectedTlId,
      timeMs: recordingViewport ? getCurrentTimeMs() : viewportKeyTimeMs,
      timeBasis: recordingViewport && !activeKeyRange ? 'globalPlayback' : 'local',
      autoKeyframe: isAutoKeyActive(),
    }), [editor.getScene, selectedTlId, viewportKeyTimeMs, recordingViewport, getCurrentTimeMs, activeKeyRange, isAutoKeyActive])

  const [quickStackTarget, setQuickStackTarget] = useState<{ layerId: string; kind: 'effect' | 'geometry'; id: string }>()
  const activeQuickStackTarget = quickStackTarget?.layerId === selectedLayerId &&
    (quickStackTarget.kind === 'effect'
      ? selectedLayer?.effectsChain?.some(row => row.id === quickStackTarget.id)
      : selectedLayer?.modifierStack?.modifiers.some(row => row.id === quickStackTarget.id))
    ? quickStackTarget : undefined
  useEffect(() => {
    setQuickStackTarget(previous => previous?.layerId === selectedLayerId ? previous : undefined)
  }, [selectedLayerId])

  /** Apply one stack edit against current source outside playback and gestures. */
  const editAppearanceStack = useCallback((layerId: string, edit: EffectEdit | MaskEdit, stack: 'effect' | 'mask') => {
    if (isPlaying || manualPreview || editor.isTransactionActive()) return false
    try {
      const source = editor.getScene()
      const command = stack === 'effect' ? makeEditLayerEffectCmd(source, layerId, edit as EffectEdit)
        : makeEditLayerMaskCmd(source, layerId, edit as MaskEdit)
      dispatchCommand(command)
      return true
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
      return false
    }
  }, [isPlaying, manualPreview, editor.getScene, editor.isTransactionActive, dispatchCommand])
  const editLayerEffect = useCallback((layerId: string, edit: EffectEdit) => editAppearanceStack(layerId, edit, 'effect'), [editAppearanceStack])
  const editLayerMask = useCallback((layerId: string, edit: MaskEdit) => editAppearanceStack(layerId, edit, 'mask'), [editAppearanceStack])

  /** Effect card click and Canvas drop share a guarded, single Undo command. */
  const addLayerEffect = useCallback((layerId: string, type: PluginEffectType) => {
    const id = 'effect_' + crypto.randomUUID()
    if (!editLayerEffect(layerId, { kind: 'add', id, type })) return
    selectLayer(layerId)
    setQuickStackTarget({ layerId, kind: 'effect', id })
    dock.dispatchRestorePanel('geometryModifiers', 'properties')
  }, [editLayerEffect, selectLayer, dock.dispatchRestorePanel])

  const updateLayer = useCallback((next: Layer) => {
    const prev = scene.layers.find((l) => l.id === next.id)
    if (!prev) return
    dispatchCommand(makeUpdateLayerCmd(next.id, next, prev))
    autoKeyChangedProps(prev, next)
  }, [scene.layers, dispatchCommand, autoKeyChangedProps])

  /** Inline-rename a layer (LayerPanel double-click). Single undo step. */
  const renameLayer = useCallback((id: string, name: string) => {
    const prev = scene.layers.find((l) => l.id === id)
    if (!prev || prev.name === name) return
    dispatchCommand(makeUpdateLayerCmd(id, { ...prev, name }, prev))
  }, [scene.layers, dispatchCommand])

  // ── Quick-keyframe selected layers' chosen properties at the playhead ────
  // Used by the canvas right-click "Animate ▶" submenu — snapshots the
  // current value of one property into a fresh keyframe on the active
  // timeline. If no timeline exists yet, this is a no-op.
  const keyframeSelectedLayers = useCallback((properties: string[]) => timelineAuthoring.setKey(properties), [timelineAuthoring.setKey])

  // ── Group / Ungroup (Cmd+G / Cmd+Shift+G) ────────────────────────────────
  /** Group the explicit context-menu scope without waiting for a selection
   * render; the created group becomes the only selected layer atomically. */
  const groupLayers = useCallback(async (ids: string[]) => {
    if (ids.length === 0) return
    try {
      const command = makeGroupSiblingLayersCmd(editor.getScene(), ids, { timeMs: currentTimeMs, overrides: frame.overrides })
      if (command) { dispatchCommand(command); selectLayer(command.groupId) }
    } catch (error) { toast.error('Cannot group layers', { detail: (error as Error).message }) }
  }, [editor.getScene, dispatchCommand, selectLayer, currentTimeMs, frame.overrides])
  const groupSelected = useCallback(() => groupLayers(selectedLayerIds.size > 0
    ? Array.from(selectedLayerIds) : selectedLayerId ? [selectedLayerId] : []),
  [selectedLayerIds, selectedLayerId, groupLayers])

  // BL-67 — Motion path pick mode. When non-null, the next click on a
  // dashed path overlay assigns that path as the target layer's followPath
  // and auto-creates a progress 0→1 animation.
  const [pathPickMode, setPathPickMode] = useState<{ targetLayerId: string } | null>(null)

  // Escape leaves pick mode.
  useEffect(() => {
    if (!pathPickMode) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPathPickMode(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [pathPickMode])

  // BL-66 — Pen Tool keyboard handling
  //   • Enter         → finish drawing (keep open path, switch back to select)
  //   • Escape        → cancel drawing: delete the in-progress path layer if it
  //                     has < 2 anchors, otherwise just exit pen mode
  useEffect(() => {
    if (toolMode !== 'pen') return
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key !== 'Enter' && e.key !== 'Escape') return
      e.preventDefault()
      const sel = scene.layers.find(l => l.id === selectedLayerId)
      if (e.key === 'Escape' && sel?.type === 'path' && (sel.path?.anchors.length ?? 0) < 2) {
        dispatchCommand(makeDeleteLayerCmd(sel))
        selectLayer(null)
      }
      setToolMode('select')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toolMode, scene.layers, selectedLayerId, dispatchCommand, selectLayer])
  // BL-60 Faz 3 — canvas selection containment mode (only matters with a
  // selection tool active). Default 'touching' = Figma-style permissive.
  const [selectionContainMode, setSelectionContainMode] = useState<SelectionContainMode>('touching')

  // ── Shared viewport precision settings; the main Snap menu owns the UI. ──
  const snap = useSnapSettings({ persistEnabled: desktop })

  // ── Manual preview-mode toggle (so user can test draggable / tappable
  //    layers without setting up segments / clicking the Preview tab) ──────
  // BL-80 — raster image export dialog visibility.
  const [showRasterExport, setShowRasterExport] = useState(false)
  // BL-84 — SVG (vector) export dialog visibility.
  const [showSvgExport, setShowSvgExport] = useState(false)
  // BL-83 — image sequence (ZIP) export dialog visibility.
  const [showSequenceExport, setShowSequenceExport] = useState(false)
  const [showRenderSettings, setShowRenderSettings] = useState(false)
  const [lottieExportFormat,setLottieExportFormat]=useState<EditableAnimationExportFormat|null>(null)

  // Save the live bookmark alongside existing scene history. Scrubbing,
  // playback, and render/export continue to use their normal time owners.
  const readProjectPlayhead = useCallback(() => ({ timeMs: getCurrentTimeMs(), timelineId: selectedTlId }), [getCurrentTimeMs, selectedTlId])
  const getProjectHistoryForSave = useCallback(() => desktop || editor.getCommittedHistory().workspace2D
    ? editor.recordProject2DPlayhead(readProjectPlayhead()) : editor.getCommittedHistory(),
  [desktop, editor.getCommittedHistory, editor.recordProject2DPlayhead, readProjectPlayhead])
  const {saveSceneJson,copySceneJson,exportSceneHtml,exportRuntimeJson,exportWebPlayerJson}=useSceneOutputActions(editor.committedScene,importDocument,getProjectHistoryForSave)

  /** Replace the current scene through the shared history and identity boundary. */
  const adoptProjectScene = useCallback((parsed: ChronoScene, id?: string, target?: ProjectOpenTarget) => {
    const loaded = readSessionProject(parsed)
    const history = target?.kind === '2d' && target.sceneId
      ? activateProject2DScene(loaded.history, target.sceneId, { playhead: project2DPlayhead(loaded.history) })
      : loaded.history
    if (target?.kind === '3d' && target.sceneId && !history.present.projectModelScenes?.some(item => item.id === target.sceneId))
      throw new Error('The selected 3D viewport is no longer in this project.')
    previews.reset()
    sessionIdentity.adopt(id ?? loaded.sessionId ?? crypto.randomUUID())
    editor.resetHistory(history)
    selectLayer(null)
    setSelectedTl(project2DPlayhead(history).timelineId)
  }, [editor.resetHistory, sessionIdentity.adopt, selectLayer, previews.reset])

  /** Publish Game source commands and the optional editor startup setting through the workspace owner. */
  const editGameSource: GameSourceEdit = (label, update, startup) => {
    try { editor.dispatchGameCommand(makeGameCommand(label, update), startup); return true }
    catch (error) {
      toast.error(label, { detail: error instanceof Error ? error.message : String(error) })
      return false
    }
  }
  /** Catalog placement leaves storage and editing with the asset's original owner. */
  const placeGameLibrarySource = (kind: GameLibrarySourceKind, id: string, folder?: string) => {
    if (!folder || !editor.getCommittedHistory().gameWorkspace?.present) return
    editGameSource('Organize Game asset', source => withGameLibraryFolder(source!, kind, id, folder))
  }

  const projects = useDesktopProjects({
    scene: editor.committedScene, documentSignal: importDocument, getRevision: editor.getRevision,
    getHistory: getProjectHistoryForSave, sessionId: sessionIdentity.id, recoveredId: session.restored ? session.id : undefined,
    load: openSceneFile, adopt: adoptProjectScene,
    getPreviews: () => { captureGraphics(); return previews.snapshot() },
    onAssetFolderChanged: operation => {
      if (operation.kind === 'create' || operation.kind === 'copy' || !operation.source.startsWith('game/')) return
      if (!editor.getCommittedHistory().gameWorkspace?.present?.libraryFolders) return
      const end = operation.source.lastIndexOf('/')
      const destination = operation.kind === 'rename' ? operation.source.slice(0, end + 1) + operation.name.trim()
        : operation.kind === 'merge' ? operation.destination : operation.destination + operation.source.slice(end)
      editGameSource('Update Game folder links', source => relocateGameLibraryFolders(source!, operation.source, destination))
    },
    onTrashActive: () => {
      adoptProjectScene(createWelcomeProject({ name: 'Untitled Project', presetId: 'youtube', frameRate: 30 }))
      setShowViewportGallery(true)
      setSaveProjectCopy(false)
      welcome.open()
    },
    canSwitch: () => !detail.session && !textureEditing && !editor.isTransactionActive(),
    onProjectReady: (showGallery, target) => {
      if (target) changeDesktopWorkspace(target.kind === '3d' ? '3d' : 'graphics', false)
      else if (!showGallery || desktopModeRef.current !== '3d') changeDesktopWorkspace('graphics', false)
      setShowViewportGallery(showGallery)
      dock.dispatchRestorePanel('projectTree', 'sceneExplorer')
      setShowProjectDrawer(false)
      setSaveProjectCopy(false)
      welcome.close()
      if (target?.kind === '3d' && target.sceneId) openItemDetail(target.sceneId)
    },
  })

  /** Project folder actions stay separate from exporting a portable loose file. */
  const showProjectCenter = (copy = false) => { captureGraphics(); setSaveProjectCopy(copy); welcome.open() }

  /** Park the viewport at its current frame while browsing the saved scenes. */
  const showGraphicsGallery = () => {
    if (detail.session || editor.isTransactionActive()) return
    captureGraphics()
    handlePause()
    runtime.stopSegment()
    setFullscreenCanvas(false)
    setShowViewportGallery(true)
  }
  const projectTreeInGallery = desktopMode === '3d' || editing2d && showViewportGallery
  const revealProjectTree = () => {
    if (graphicsOpen && !detail.session) dock.dispatchRestorePanel('projectTree', 'sceneExplorer')
    else if (projectTreeInGallery && !detail.session) setShowModelProjectTree(value => !value)
    else setShowProjectDrawer(value => !value)
  }
  const saveFolderProject = () => projects.project ? projects.save() : showProjectCenter(true)
  useEffect(() => {
    if (!desktop || detail.session || textureEditing || welcome.isOpen) return
    const save = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return
      event.preventDefault()
      if (!event.repeat && !projects.busy && !editor.isTransactionActive()) saveFolderProject()
    }
    document.addEventListener('keydown', save)
    return () => document.removeEventListener('keydown', save)
  })

  const openSceneJson = () => {
    if (desktop && projects.project && !projects.allowReplacement()) return
    openDocumentFilePicker({ accept: '.json,application/json', getDocumentSignal: editor.getDocumentSignal,
      onFiles: files => { void openSceneFile(files[0], parsed => {
        adoptProjectScene(parsed)
        if (desktop) { projects.clear(); changeDesktopWorkspace('graphics'); setShowViewportGallery(false) }
        editorAnalytics.project('opened', 'scene-json')
        welcome.close()
        toast.success(`Loaded scene from ${files[0].name}`)
      }, error => welcome.setError(`Could not open project: ${error.message}`)) } })
  }

  const newScene = useCallback((settings?: WelcomeProjectSettings): boolean => {
    if ((editor.getRevision() > 0 || session.restored) && !confirm('Start a new project? This replaces the current workspace. Save Scene JSON if you want to keep a separate copy.')) return false
    const next = settings ? createWelcomeProject(settings) : emptyScene()
    sessionIdentity.adopt(crypto.randomUUID())
    resetScene(next)
    selectLayer(null)
    setSelectedTl(next.timelines[0]?.id ?? '')
    welcome.close()
    editorAnalytics.project('created', 'new')
    return true
  }, [editor.getRevision, resetScene, selectLayer, welcome.close, session.restored, sessionIdentity.adopt])

  /** Resolve the explicit right-click target after loading the command. Never
   * depend on a selection update having committed or use a stale document. */
  const ungroupLayer = useCallback(async (id: string) => {
    const document = editor.getDocumentSignal()
    const { makeUngroupCmd } = await import('@/lib/editor/commands-group')
    if (document.aborted || editor.getDocumentSignal() !== document || editor.isTransactionActive()) return
    const current = editor.getScene()
    if (current.layers.find(layer => layer.id === id)?.type !== 'group') return
    try {
      const cmd = makeUngroupCmd(current, id)
      if (cmd) dispatchCommand(cmd)
    } catch (error) {
      toast.error('Cannot ungroup', { detail: (error as Error).message })
    }
  }, [editor.getDocumentSignal, editor.getScene, editor.isTransactionActive, dispatchCommand])
  const ungroupSelected = useCallback(() => { if (selectedLayerId) void ungroupLayer(selectedLayerId) }, [selectedLayerId, ungroupLayer])

  const updateComposition = useCallback((comp: typeof scene.composition) => {
    dispatchCommand(makeUpdateCompositionCmd(comp, { timelineId: selectedTlId || null }))
  }, [selectedTlId, dispatchCommand])

  // ── Keyframe clipboard (Cmd+C / Cmd+V) ──────────────────────────────────
  const clipboard = useKeyframeClipboard({
    scene, selectedKfIds, selectedTimelineId: selectedTlId,
    currentTimeMs: timelineAuthoring.localTimeMs, dispatchCommand,
    collisionPolicy: timelineAuthoring.collisionPolicy,
    onError: message => toast.warning('Paste cancelled', { detail: message }),
  })

  // ── BL-56 Timeline Ghost / Onion-Skin (page-level state so SceneCanvas
  //    and TimelinePanel both read from the same source of truth) ─────────
  const {
    ghostSettings,
    updateGhostSettings,
    toggleGhost,
    applyPreset: applyGhostPreset,
  } = useTimelineGhost()
  const selectedTimelineForGhost = useMemo(
    () => scene.timelines.find((t) => t.id === selectedTlId) ?? null,
    [scene.timelines, selectedTlId],
  )

  // ── Bulk delete selected keyframes (single undo step) ───────────────────
  const deleteSelectedKeyframes = useCallback(() => {
    const items: KfDeletion[] = selectedKeyframes
    if (items.length === 0) return false
    dispatchCommand(makeBulkDeleteKfCmd(items))
    setSelectedKfIds(new Set())
    return true
  }, [selectedKeyframes, dispatchCommand])

  // ── Timeline property shortcuts (After Effects-style P/S/R/T + Alt+key) ───
  // Each "property" maps to the transform sub-paths it keys together: position
  // = x+y, scale = scaleX+scaleY, rotation = rotationDeg, opacity = opacity.
  const TIMELINE_PROP_PATHS: Record<TimelineProperty, string[]> = useMemo(() => ({
    position: ['transform.x', 'transform.y'],
    scale:    ['transform.scaleX', 'transform.scaleY'],
    rotation: ['transform.rotationDeg'],
    opacity:  ['opacity'],
  }), [])

  // Alt+P/S/R/T — add a keyframe for the property at the playhead, or remove it
  // if one already sits there (toggle). Mirrors AE's keyframe-stopwatch click.
  const toggleTimelineKeyframe = useCallback((prop: TimelineProperty) => {
    const source = editor.getScene(), active = source.timelines.find(item => item.id === selectedTlId)
    if (!active || editor.isTransactionActive()) return
    const ids = selectedLayerIds.size ? Array.from(selectedLayerIds) : selectedLayerId ? [selectedLayerId] : []
    const paths = TIMELINE_PROP_PATHS[prop], at = timelineAuthoring.localTimeMs
    const existing: KfDeletion[] = []
    for (const id of ids) for (const path of paths) {
      const target = `layers.${id}.${path}`, keys = active.tracks.find(track => track.target === target)?.keyframes
      const key = keys?.find(item => sameKeyTime(item.timeMs, at))
      if (key) existing.push({ timelineId: active.id, target, kf: key })
    }
    if (ids.length && existing.length === ids.length * paths.length) dispatchCommand(makeBulkDeleteKfCmd(existing))
    else timelineAuthoring.setKey(paths)
  }, [editor.getScene, editor.isTransactionActive, selectedTlId, selectedLayerIds, selectedLayerId, timelineAuthoring.localTimeMs, timelineAuthoring.setKey, dispatchCommand, TIMELINE_PROP_PATHS])

  // P/S/R/T/U — reveal a property in the timeline (filters track rows to that
  // property; 'all' shows only animated tracks). The nonce makes each press
  // distinct so the TimelinePanel effect re-fires (and toggles) every time.
  const [revealProperty, setRevealProperty] =
    useState<{ prop: TimelineProperty | 'all'; nonce: number } | null>(null)
  const revealTimelineProperty = useCallback((prop: TimelineProperty | 'all') => {
    setRevealProperty((prev) => ({ prop, nonce: (prev?.nonce ?? 0) + 1 }))
  }, [])

  // Central transport uses the selected branches on the active timeline.
  const seekToKeyframe = useCallback((direction: 'prev' | 'next') => timelineAuthoring.navigate(direction === 'prev' ? 'previousKey' : 'nextKey'), [timelineAuthoring.navigate])

  /** Move the complete selected root set in composition pixels. The same
   * source/key command as pointer authoring preserves displayed pose and emits
   * one undo. Read-only playback/preview and active drag own their input. */
  const nudgeSelected = useCallback((dx: number, dy: number) => {
    if (motionKeyEditing || isPlaying || manualPreview || runtime.segmentState || editor.isTransactionActive()) return
    const ids = selectedLayerIds.size ? selectedLayerIds : new Set(selectedLayerId ? [selectedLayerId] : [])
    try {
      const command = buildViewportNudgeCommand(editor.getScene(), ids, { x: dx, y: dy }, {
        inspectionProjection:editor.viewportProjection,
        timelineId: selectedTlId, timeMs: viewportKeyTimeMs, timeBasis: 'local', autoKeyframe: isAutoKeyActive(), overrides: frame.overrides,
      })
      if (command) dispatchCommand(command)
    } catch (error) {
      toast.warning('Cannot move selection', { detail: error instanceof Error ? error.message : String(error) })
    }
  }, [motionKeyEditing, isPlaying, manualPreview, runtime.segmentState, editor.isTransactionActive, editor.getScene, editor.viewportProjection,
    selectedLayerIds, selectedLayerId, selectedTlId, viewportKeyTimeMs, isAutoKeyActive, frame.overrides, dispatchCommand])

  // ── Global keyboard shortcuts ────────────────────────────────────────────
  useKeyboard({
    enabled: graphicsOpen && !detail.session && displayAvailable && !linkedMediaDeletion,
    additionalDocuments: floatingPanelDocuments,
    isTransactionActive: editor.isTransactionActive,
    onSetKey: () => timelineAuthoring.setKey(),
    onTimelineNavigate: timelineAuthoring.navigate,
    onUndo: undo,
    onRedo: redo,
    onPlayToggle: handlePlayToggle,
    onStepBack:    (frames) => handleSeek(Math.max(0, currentTimeMs - (frames * 1000) / frameRate)),
    onStepForward: (frames) => handleSeek(Math.min(maxDuration, currentTimeMs + (frames * 1000) / frameRate)),
    onNudgeSelected: nudgeSelected,
    onGeometryEditMode: enterGeometryEditLevel,
    onClearSelection: () => {
      // An armed/active authoring tool consumes the first Escape itself.
      if (shapeCreation.kind || toolMode === 'pen' || toolMode === 'spline-draw' || pathPickMode || motionKeyEditing || arrayAuthoring.active || fullscreenCanvas) return
      if (geometryEdit.active) { exitGeometryEditLevel(); return }
      selectLayer(null); setSelectedKfIds(new Set())
    },
    onDeleteSelected: () => {
      if (motionKeyEditing && activePanelRef.current === 'canvas') return
      if (selectedLayer?.type === 'audio' && selectedLayer.locked) return
      const target = deletionTargetForPanel(activePanelRef.current, selectedKeyframes.length > 0, !!selectedLayerId, selectedLayer?.type)
      if (target === 'keyframes') deleteSelectedKeyframes()
      else if (target === 'animation' && selectedLayerId) deleteLayerAnimation(selectedLayerId)
      else if (target === 'layer') deleteLayers(Array.from(selectedLayerIds.size ? selectedLayerIds : selectedLayerId ? [selectedLayerId] : []))
    },
    onDuplicateSelected: duplicateSelectedLayer,
    onSoloSelected: () => {
      const ids = selectedLayerIds.size ? selectedLayerIds : selectedLayerId ? [selectedLayerId] : []
      const command = makeSelectionSoloCmd(editor.getScene(), ids)
      if (command) dispatchCommand(command)
    },
    onCut: desktop ? cutSelectedLayers : undefined,
    onCopy:  () => { if (desktop && activePanelRef.current !== 'timeline') copySelectedLayers(); else clipboard.copySelected() },
    onPaste: () => {
      if (desktop && activePanelRef.current !== 'timeline') { pasteLayers(); return }
      const pastedIds = clipboard.pasteAtPlayhead()
      if (pastedIds.size > 0) setSelectedKfIds(pastedIds)
    },
    onShowHelp: () => setShowHelp(true),
    onGroupSelected:   groupSelected,
    onUngroupSelected: ungroupSelected,
    // BL-59 — Clone & Array shortcuts
    onCloneQuick:      cloneQuick,
    onOpenArrayModal:  openArrayModal,
    onToolChange:      changeToolMode,
    onTimelineToggleKeyframe: toggleTimelineKeyframe,
    onTimelinePrevKeyframe:   () => seekToKeyframe('prev'),
    onTimelineNextKeyframe:   () => seekToKeyframe('next'),
    onTimelineShowProperty:   revealTimelineProperty,
    getContext:        getShortcutContext,
    frameRate,
  })

  // ── Lightweight panel registry (just id/title) for FileMenu ────────────────
  // FileMenu only reads id+title for its "restore hidden panel" submenu, but
  // its prop type is the full PanelRegistry (Map<string, PanelDefinition>),
  // so we provide a placeholder render so the type checks.
  const panelRegistry = useMemo<PanelRegistry>(() => {
    const defs: PanelDefinition[] = [
      ...(desktop ? [{ id: 'projectTree', title: 'Project', render: () => null }] : []),
      ...(!desktop ? [{ id: 'layers', title: 'Layers', render: () => null }] : []),
      { id: 'sceneExplorer',  title: 'Scene Explorer', render: () => null },
      { id: 'canvas',         title: 'Canvas',         render: () => null },
      { id: 'stateMachine',   title: 'State Machine',  render: () => null },
      { id: 'properties',     title: 'Properties',     render: () => null },
      { id: 'geometryEdit', title: 'Edit', render: () => null },
      { id: 'geometryModifiers', title: 'Modifiers', render: () => null },
      { id: 'layerEffects', title: 'Effects', render: () => null },
      { id: 'motionKeys', title: 'Motion Keys', render: () => null },
      { id: 'viewportHelpers', title: 'Viewport Helpers', render: () => null },
      { id: 'timeline',       title: 'Timeline',       render: () => null },
      { id: 'curveEditor',    title: 'Curve Editor',   render: () => null },
      { id: 'dopeSheet',      title: 'Dope Sheet',     render: () => null },
      { id: 'curveModifiers', title: 'Animation Modifiers', render: () => null },
      { id: 'parameters',     title: 'Parameters',     render: () => null },
      { id: 'events',         title: 'Events',         render: () => null },
      { id: 'motionBinding',  title: 'Bindings',       render: () => null },
      { id: 'wiring',         title: 'Wires',          render: () => null },
      { id: 'selection',      title: 'Select',         render: () => null },
      { id: 'runtimePreview', title: 'Preview',        render: () => null },
      { id: 'player',         title: 'Player',         render: () => null },
      { id: 'assets',         title: 'Assets',         render: () => null },
      { id: 'particles',      title: 'Particle',       render: () => null },
      { id: 'physicsSimulations', title: 'Physics',    render: () => null },
      { id: 'jobsBake',       title: 'Jobs & Bake',    render: () => null },
      { id: 'scriptConsole',  title: 'Script',         render: () => null },
      { id: 'resourceMonitor', title: 'Resources & Performance', render: () => null },
    ]
    return makeRegistry(defs)
  }, [desktop])

  /** One File menu contract serves both editor headers. Scoped 3D drafts
   * expose Help until Apply publishes them to the main scene. */
  const fileMenuProps: Parameters<typeof FileMenu>[0] = {
    filename: scene.composition.id,
    onRename: next => updateComposition({ ...scene.composition, id: next }),
    onNewScene: newScene,
    onImportFile: openImportPicker,
    onImportUrl: () => setImportUrlDocument(editor.getDocumentSignal()),
    onImportClipboard: () => { void importAnyClipboard() },
    onImportSpriteSheet: openSpriteSheetPicker,
    onOpenSceneJson: openSceneJson,
    onSaveSceneJson: saveSceneJson,
    onExportRuntime: exportRuntimeJson,
    onExportLottie: () => setLottieExportFormat('json'),
    onExportDotLottie: () => setLottieExportFormat('package'),
    onExportAfterEffects: () => setLottieExportFormat('after-effects'),
    onExportImage: () => setShowRasterExport(true),
    onExportSvg: () => setShowSvgExport(true),
    onExportSequence: () => setShowSequenceExport(true),
    onRender: () => setShowRenderSettings(true),
    onExportHtml: exportSceneHtml,
    onExportWebPlayer: exportWebPlayerJson,
    onCopySceneJson: copySceneJson,
    onShowShortcuts: () => setShowHelp(true),
    onShowReleaseNotes: releaseNotes.open,
    onShowWelcome: welcome.open,
    onShowResources: () => dock.dispatchRestorePanel('resourceMonitor'),
    onResetLayout: dock.resetLayout,
    panelRegistry,
    dockLayout: dock.layout,
    onRestorePanel: dock.dispatchRestorePanel,
  }

  const viewportTools: ToolGroupProps = {
    mode: toolMode, transformSpace, onTransformSpaceChange: setTransformSpace, onChange: changeToolMode,
    onPanToggle: togglePan, selectionStyle, onSelectionStyleChange: setSelectionStyle,
    penAuto: selectedLayer?.type === 'path', containMode: selectionContainMode, onContainModeChange: setSelectionContainMode,
  }
  const projectSceneCommandsBlocked = !!detail.session || textureEditing || !!activeTexture || importActiveCount > 0 || projects.busy

  /** The library imports into the shared image collection and reveals the
   * adopted source in Game; opening the card is a separate navigation action. */
  const pickGameLibraryImage = (onAdded: (id: string) => void) => {
    openDocumentFilePicker({ accept: 'image/png,image/jpeg,image/webp,image/avif', getDocumentSignal: editor.getDocumentSignal,
      onFiles: async ([file]) => {
        if (desktopModeRef.current !== 'game' || editor.isTransactionActive()) return
        const asset = await importProjectImage(file)
        if (asset && desktopModeRef.current === 'game') onAdded(asset.id)
      } })
  }
  /** Reimport is an explicit file choice for the captured asset ID in this
   * document. The import pipeline validates before replacing its revision. */
  const pickGameLibraryReimport = (asset: ChronoScene['assets'][number]) => {
    if (projectSceneCommandsBlocked || gamePreviewActive || editor.isTransactionActive()) return
    openDocumentFilePicker({ accept: asset.type === 'model3d' ? '.glb,.gltf' : 'image/png,image/jpeg,image/webp,image/avif',
      getDocumentSignal: editor.getDocumentSignal, onFiles: ([file]) => {
        if (desktopModeRef.current === 'game' && !editor.isTransactionActive()) void reimportProjectAsset(file, asset)
      } })
  }
  /** A file-backed composition keeps its project entry and all Game references
   * when refreshed. Capture the source at picker launch to detect a later edit. */
  const pickGameCompositionFile = (request: { folder: string; onAdded: (id: string) => void } | { id: string }) => {
    if (projectSceneCommandsBlocked || gamePreviewActiveRef.current || editor.isTransactionActive()) return
    const id = 'id' in request ? request.id : crypto.randomUUID()
    const previous = 'id' in request ? importedCompositionSource(editor.getCommittedHistory(), id) : undefined
    const target = 'folder' in request ? { folder: request.folder } : previous && { previous }
    if (!target) return
    openDocumentFilePicker({ accept: '.json,application/json', getDocumentSignal: editor.getDocumentSignal,
      onFiles: async ([file]) => {
        if (desktopModeRef.current !== 'game' || gamePreviewActiveRef.current || editor.isTransactionActive()) return
        const adopted = await importCompositionFile(file, id, source => {
          if (desktopModeRef.current !== 'game' || gamePreviewActiveRef.current) {
            throw new Error('Finish Game Preview and return to Content Library before importing.')
          }
          editor.publishExternalComposition(id, file.name, source, target)
        })
        if (adopted) {
          if ('onAdded' in request) request.onAdded(id)
          toast.success('folder' in request ? '2D Composition imported' : '2D Composition reimported')
        }
      } })
  }
  const scenes2D = useProject2DScenes(editor, !projectSceneCommandsBlocked, readProjectPlayhead, next => {
    captureGraphics()
    changeDesktopWorkspace('graphics')
    setShowViewportGallery(false)
    if (next === editor.getCommittedHistory()) return
    handlePause()
    runtime.stopSegment()
    shapeCreation.close()
    arrayAuthoring.close()
    setManualPreview(false)
    setMCPTimelineIds(null)
    setToolMode('select')
    setSplineDrawKind(null)
    setPathPickMode(null)
    setTextEditRequestId(null)
    setFullscreenCanvas(false)
    setShowProjectDrawer(false)
    editor.resetHistory(next)
    selectLayer(null)
    setSelectedTl(project2DPlayhead(next).timelineId)
  })
  const gameCompositionSources = useMemo(() => {
    const current = editor.committedHistory
    const entries = current.workspace2D?.scenes ?? [{ id: INITIAL_2D_SCENE_ID, history: undefined }]
    return new Map(entries.map(entry => [entry.id, entry.history
      ? withProjectReimportedAssets(entry.history.present, current.present.assets) : current.present]))
  }, [editor.committedHistory])
  const gameCompositions = useMemo(() => {
    const files = new Map(editor.committedHistory.workspace2D?.scenes.map(entry => [entry.id, entry.externalFileName]))
    return Array.from(gameCompositionSources, ([id, source]) => ({
      id, name: source.composition.id, width: source.composition.width, height: source.composition.height,
      externalFileName: files.get(id), emitters: gameParticleEmitterOptions(source), source,
    }))
  }, [gameCompositionSources, editor.committedHistory.workspace2D])
  const sharedSpriteTextures = useMemo(() => new Set([
    ...collectGameSpriteVisuals(gameWorkspace?.present).map(visual => visual.sprite.assetId),
    ...(gameWorkspace?.present?.tileAtlases?.flatMap(atlas => atlas.texture ? [atlas.texture.assetId] : []) ?? []),
  ]), [gameWorkspace?.present])
  const gameVisualSources = useMemo(() => new Map([
    ...Array.from(gameCompositionSources),
    ...Array.from(resolveGameSpriteScenes(gameWorkspace?.present, editor.committedScene.assets)),
    ...Array.from(resolveGameModelVisuals(gameWorkspace?.present, editor.committedScene)),
    ...Array.from(resolveGameTileMapScenes(gameWorkspace?.present)),
  ]), [gameCompositionSources, gameWorkspace?.present, editor.committedScene.assets, editor.committedScene.projectModelScenes])
  const [gameMachineSource, setGameMachineSource] = useState<{ document: AbortSignal; machineId: string; request: number }>()
  const activeGameMachineSource = gameMachineSource?.document === importDocument ? gameMachineSource : undefined

  /** Open the original Motion source at the linked layer. Missing layers open
   * their composition so the authored source can still be repaired. */
  const openGameMotionLayer = (compositionId: string, layerId: string) => {
    const source = gameCompositionSources.get(compositionId)
    if (!source || !scenes2D.open(compositionId)) return false
    if (source.layers.some(layer => layer.id === layerId)) selectLayer(layerId)
    return true
  }

  /** Open the existing particle authoring panel after normal source navigation. */
  const openGameEmitterSource = (compositionId: string, layerId: string) => {
    if (!openGameMotionLayer(compositionId, layerId)) return
    dock.dispatchRestorePanel('particles', 'properties')
  }

  /** Open the saved 2D source and its exact machine or clip through the usual
   * scene navigation, retaining each workspace's project history. */
  const openGameAnimationSource = (compositionId: string, machineId: string, timelineId?: string) => {
    const source = gameCompositionSources.get(compositionId)
    if (!source || !scenes2D.open(compositionId)) return
    if (timelineId && source.timelines.some(timeline => timeline.id === timelineId)) {
      selectTimeline(timelineId)
      dock.dispatchRestorePanel('timeline')
      return
    }
    const document = editor.getDocumentSignal()
    setGameMachineSource(previous => ({ document, machineId, request: (previous?.request ?? 0) + 1 }))
    dock.dispatchRestorePanel('stateMachine', 'canvas')
  }
  /** Edit the linked 2D source through project history. Actor creation also
   * saves the returned binding in the same operation. */
  const editGameAnimationSource = (request: GameAnimationDocumentRequest, compositionId: string,
    edit: GameAnimationAuthoringEdit, speedParameterId?: string) => {
    if (gamePreviewActive) throw new Error('Stop Game Play before editing the Animation Controller.')
    if (request.kind === 'source') {
      if (request.compositionId !== compositionId || edit.kind === 'create') throw new Error('The Animation Controller source changed. Reopen it from Content Library.')
      editor.dispatchGameAnimationCommand(compositionId,
        scene => applyGameAnimationSourceEdit(scene, request.machineId, edit, speedParameterId))
      return true
    }
    if (request.kind === 'create-source') throw new Error('Create the Controller in its selected 2D composition first.')
    const game = editor.getCommittedHistory().gameWorkspace?.present
    const actor = game?.levels.find(level => level.id === request.levelId)?.entities.find(entity => entity.id === request.actorId)
    if (!game || !actor) throw new Error('The Actor no longer exists.')
    const definition = game.definitions.find(item => item.id === actor.definitionId)
    const components = resolveGameComponents(actor, definition)
    const visual = components.find(component => component.type === 'visual2d')
    const binding = components.find(component => component.type === 'animationController2d')
    if (visual?.compositionId !== compositionId) throw new Error('The linked 2D source changed. Reopen the Animation Controller.')
    let result: ReturnType<typeof applyGameAnimationEdit> | undefined
    const command = edit.kind === 'create' ? makeGameCommand('Create Animation Controller', current => {
      if (!current || !result) throw new Error('The Controller source could not be created.')
      return setGameActorAnimationBinding(current, request.levelId, request.actorId, result.binding, () => crypto.randomUUID())
    }) : undefined
    editor.dispatchGameAnimationCommand(compositionId, scene => {
      result = applyGameAnimationEdit(scene, binding, edit)
      return result.scene
    }, command)
    return true
  }
  /** Create a reusable Controller in the explicitly chosen 2D composition. */
  const createGameLibraryAnimation = (compositionId: string, edit: Extract<GameAnimationAuthoringEdit, { kind: 'create' }>) => {
    if (gamePreviewActive) throw new Error('Stop Game Play before creating the Animation Controller.')
    let created: ReturnType<typeof applyGameAnimationEdit> | undefined
    editor.dispatchGameAnimationCommand(compositionId, scene => {
      created = applyGameAnimationEdit(scene, undefined, edit)
      return created.scene
    })
    if (!created) throw new Error('The Controller source could not be created.')
    return created.binding
  }
  /** Surface a paired animation history conflict without replacing either owner. */
  const stepGameEdit = (direction: 'undo' | 'redo') => {
    if (gamePreviewActive) return
    try { editor.stepGameHistory(direction) }
    catch (error) {
      toast.error(direction === 'undo' ? 'Undo Game edit' : 'Redo Game edit',
        { detail: error instanceof Error ? error.message : String(error) })
    }
  }
  const undoGame = () => stepGameEdit('undo')
  const redoGame = () => stepGameEdit('redo')
  const exportGame = (gameId: string) => {
    const source = editor.getCommittedHistory().gameWorkspace?.present
    if (!source) return
    const signal = editor.getDocumentSignal()
    if (gameBuildOutput?.document === signal && gameBuildOutput.state === 'building') return
    const game = source.games.find(item => item.id === gameId)
    if (!game) {
      const detail = 'The selected Game is no longer available.'
      setGameBuildOutput({ document: signal, state: 'failed', message: detail })
      toast.error('Could not export web game', { detail })
      return
    }
    setGameBuildOutput({ document: signal, state: 'building', message: 'Preparing web game package…' })
    void downloadGameWebPackage(source, { gameId: game.id }, gameVisualSources, signal)
      .then(() => {
        if (signal.aborted) return
        setGameBuildOutput({ document: signal, state: 'ready', message: 'Web game package ready.' })
        toast.success('Web game package ready')
      })
      .catch((error: unknown) => {
        if (signal.aborted) return
        const detail = error instanceof Error ? error.message : String(error)
        setGameBuildOutput({ document: signal, state: 'failed', message: detail })
        toast.error('Could not export web game', { detail })
      })
  }
  /** Route stable project scene IDs into Modeling without replacing the active
   * document. A live model draft must finish before another scene can open. */
  const openDesktopProjectScene = (id: string) => {
    if (projectSceneCommandsBlocked || editor.isTransactionActive() || !editor.getCommittedScene().projectModelScenes?.some(model => model.id === id)) return
    changeDesktopWorkspace('3d')
    setShowProjectDrawer(false)
    openItemDetail(id)
  }

  /** Use the original Modeling draft and restore Game after Apply or Close. */
  const editGameModel = (link: GameModelLink) => {
    if (projectSceneCommandsBlocked || editor.isTransactionActive()
      || !resolveGameModel(editor.getCommittedScene().projectModelScenes ?? [], link)) return
    if (!openItemDetail(link.sceneId)) return
    setGameModelEdit({ document: importDocument, link })
    changeDesktopWorkspace('3d', false)
  }

  /** Open a name form scoped to the current document. New scenes allow the
   * suggested name to be replaced before any asset is imported. */
  const createDesktopModel = (gameFolder?: string) => {
    if (projectSceneCommandsBlocked || editor.isTransactionActive()) return
    const models = editor.getCommittedScene().projectModelScenes ?? []
    let number = models.length + 1
    const names = new Set(models.map(model => model.name.normalize('NFC').trim().toLowerCase()))
    while (names.has(`3d scene ${number}`)) number++
    setSceneNameDialog({ name: `3D Scene ${number}`, document: editor.getDocumentSignal(), gameFolder })
  }
  const renameDesktopModel = (id: string) => {
    if (projectSceneCommandsBlocked || editor.isTransactionActive()) return
    const record = editor.getCommittedScene().projectModelScenes?.find(model => model.id === id)
    if (record) setSceneNameDialog({ id, name: record.name, document: editor.getDocumentSignal() })
  }
  /** Submit against current source, while the form owns validation feedback. */
  const submitDesktopModelName = (value: string) => {
    if (!sceneNameDialog || sceneNameDialog.document.aborted || projectSceneCommandsBlocked || editor.isTransactionActive())
      return 'Finish the current project operation before editing a scene name.'
    try {
      const name = validateProjectModelName(editor.getCommittedScene(), value, sceneNameDialog.id)
      if (sceneNameDialog.id) dispatchCommand(makeRenameProjectModelCmd(sceneNameDialog.id, name))
      else {
        changeDesktopWorkspace('3d')
        void openDesktopModel(createEmptyModelFile(), name, sceneNameDialog.gameFolder)
      }
    } catch (error) { return (error as Error).message }
  }
  /** Reserve a folder and document for the file picker lifetime. Imports add
   * portable assets to the organizer through the ordinary source pipeline. */
  const importSceneFolderFiles = (id: string, group: ProjectModelAssetGroup) => {
    if (projectSceneCommandsBlocked || editor.isTransactionActive()) return
    const document = editor.getDocumentSignal()
    const accept = group === 'models' ? '.glb,.gltf' : group === 'images'
      ? 'image/png,image/jpeg,image/webp,image/avif,image/gif,image/svg+xml' : 'image/png,image/jpeg,image/webp,image/avif'
    openDocumentFilePicker({ accept, multiple: true, getDocumentSignal: editor.getDocumentSignal, onFiles: async files => {
      for (const file of Array.from(files)) {
        if (document.aborted) break
        await importProjectSceneAsset(file, id, group)
      }
    } })
  }
  const sceneActions: ProjectSceneTreeActions = {
    disabled: projectSceneCommandsBlocked,
    create: createDesktopModel,
    open: openDesktopProjectScene,
    rename: renameDesktopModel,
    importFiles: importSceneFolderFiles,
    importFile: (id, group, file) => importProjectSceneAsset(file, id, group),
    setAsset(id, group, asset, attached) {
      if (projectSceneCommandsBlocked || editor.isTransactionActive()) return
      try { dispatchCommand(makeProjectModelAssetCmd(id, group, asset, attached)) }
      catch (error) { toast.warning('Could not update the scene folder', { detail: (error as Error).message }) }
    },
  }
  /** Add a project media layer by reference. Visual drops use composition
   * pixels; audio clips use the active timeline's local playhead in ms. */
  const placeProjectMedia = (asset: TextureSourceAsset, point?: { x: number; y: number }) => {
    if (projectSceneCommandsBlocked || editor.isTransactionActive() || !canPlaceProjectMedia(asset)) return
    const layer = assetToLayer(asset)
    if (!layer) return
    layer.name = asset.name
    if (layer.type === 'audio') {
      dispatchCommand(makeAddAudioClipCmd(asset, { layer, timelineId: selectedTlId || undefined, startMs: timelineAuthoring.localTimeMs }))
    } else {
      if (point) layer.transform = { ...layer.transform, ...point }
      const add = makeAddLayerCmd(layer)
      const timeline = editor.getScene().timelines.find(item => item.id === selectedTlId)
      dispatchCommand(timeline?.layerIds ? makeBatchCmd(add.label, [add, makeAddLayerToTimelineCmd(timeline.id, layer.id)]) : add)
    }
    selectLayer(layer.id)
  }
  /** A registered image keeps its asset identity whether it came from Assets
   * or the Project tree. A blank-canvas drop uses the current media insertion. */
  const placeOrAssignImage = (asset: TextureSourceAsset, point: { x: number; y: number }, layerId?: string) => {
    if (asset.type === 'image' && layerId) imageActions.assign(layerId, asset.id)
    else placeProjectMedia(asset, point)
  }

  /** Reuse the Project organizer in the dock, Modeling hub and draft drawer. */
  const renderDesktopProjectTree = (onClose?: () => void) => <ProjectTree key={sessionIdentity.id} projects={projects}
    scene={editor.committedScene} sceneActions={sceneActions} scenes2D={scenes2D} onImport={graphicsOpen && !detail.session ? importAnyFile : undefined}
    onPlaceMedia={graphicsOpen && !detail.session ? placeProjectMedia : undefined} onEditTexture={openProjectTexture} onHome={() => showProjectCenter()}
    onClose={onClose} active3D={detail.session?.projectModel ? detail.session.layer.id : undefined}
    game={gameWorkspace?.present ?? undefined} onOpenGameLevel={id => {
      if (projectSceneCommandsBlocked || gamePreviewActive || editor.isTransactionActive()) return
      changeDesktopWorkspace('game')
      editor.selectGameLevel(id)
      setShowProjectDrawer(false)
    }}
    gameCompositionDrag={desktopMode === 'game' && !gamePreviewActive} />
  const importDesktopModel = () => openDocumentFilePicker({ accept: '.glb,.gltf', getDocumentSignal: editor.getDocumentSignal,
    onFiles: files => { void openDesktopModel(files[0]) } })
  const [modelTransferStatus, setModelTransferStatus] = useState('')
  const [modelTransferBusy, setModelTransferBusy] = useState(false)
  /** Native format conversion feeds the same document-scoped Import command. */
  const importDesktopScene = async () => {
    const api = desktopRender()
    if (!api) { importDesktopModel(); return }
    if (modelTransferBusy || projectSceneCommandsBlocked || editor.isTransactionActive()) return
    const document = editor.getDocumentSignal()
    setModelTransferBusy(true); setModelTransferStatus('Opening 3D model or scene…')
    try {
      const source = await api.importScene()
      if (!source || document.aborted) { setModelTransferStatus(''); return }
      changeDesktopWorkspace('3d')
      await openDesktopModel(new File([new Uint8Array(source.bytes)], source.name, { type: 'model/gltf-binary' }))
      setModelTransferStatus(source.warnings.join(' '))
    } catch (error) { setModelTransferStatus((error as Error).message) }
    finally { setModelTransferBusy(false) }
  }
  const graphicsGallery: ViewportGalleryProps = {
    kind: '2d', scenes: scenes2D.scenes, images: previews.images, savedPaths: viewportPreviewPaths(projects.tree, '2d'),
    projectKey: projects.project?.key, busy: projectSceneCommandsBlocked, createDisabled: !scenes2D.canCreate,
    onOpen: scenes2D.open, onRename: scenes2D.rename, onNew: scenes2D.create,
  }
  const modelingGallery: ViewportGalleryProps = {
    kind: '3d', scenes: (scene.projectModelScenes ?? []).map(({ id, name, model3d }) => ({
      id, name, size: model3d.render ?? defaultModelRenderSettings(),
    })), images: previews.images, savedPaths: viewportPreviewPaths(projects.tree, '3d'),
    projectKey: projects.project?.key, busy: projectSceneCommandsBlocked, onOpen: openDesktopProjectScene,
    onRename: renameDesktopModel, onNew: createDesktopModel,
  }
  const sceneLayerMenu: SceneExplorerMenuHandlers = {
    addLayer: addContextItem,
    editContent: openItemDetail,
    splineEditMode: enterSplineEditMode,
    editOperation: editBooleanOperation,
    isBooleanMember: id => !!booleanOwner(scene, id),
    // Rename re-uses the inline editor — selecting the
    // layer first lets the panel know which row to put
    // into edit mode (handled inside the panel via key).
    rename: (id) => { selectLayer(id); /* panel's "rename" entry triggers F2-style edit in BL-58 polish */ },
    duplicate: (id) => { cloneSourceIds(selectedLayerIds.has(id) ? selectedCloneIds() : [id]) },
    duplicateLayers: cloneSourceIds,
    deleteLayers,
    groupLayers: (ids) => {
      if (ids.length === 0) return
      replaceLayerSelection(ids, ids[0])
      void groupLayers(ids)
    },
    ungroupGroup: ungroupLayer,
    setColorLabel: (ids, color) => {
      dispatchCommand(makeBulkUpdateLayersCmd(ids, { colorLabel: color ?? undefined }, color ? 'Set color label' : 'Clear color label'))
    },
    bulkToggleFlag: (ids, field, nextValue) => {
      if (field === 'solo') {
        const command = makeSelectionSoloCmd(editor.getScene(), ids)
        if (command) dispatchCommand(command)
        return
      }
      dispatchCommand(makeBulkToggleFlagCmd(ids, field, nextValue))
    },
    isolate: (ids) => layerIsolation.enter(ids),
    showAll: () => layerIsolation.active ? layerIsolation.exit() : dispatchCommand(makeShowAllLayersCmd()),
  }
  const timelineLayerEditing: TimelineLayerEditing = {
    add: addContextItem,
    rename: renameLayer,
    applyStagger: applyStaggeredPreset,
    menu(layer, requestRename) {
      const ids = selectedLayerIds.has(layer.id) ? Array.from(selectedLayerIds) : [layer.id]
      return [
        ...buildSceneExplorerMenu({ target: layer, selectionIds: ids, allLayers: scene.layers,
          handlers: { ...sceneLayerMenu, rename: requestRename } }),
        {
          kind: 'action', label: 'Freeze',
          onSelect: () => dispatchCommand(makeBulkUpdateLayersCmd(ids, { frozen: true }, 'Freeze')),
        },
        {
          kind: 'action', label: 'Unfreeze',
          onSelect: () => dispatchCommand(makeBulkUpdateLayersCmd(ids, { frozen: false }, 'Unfreeze')),
        },
        agentHandoffMenu({ layerIds: ids }, handleAgentHandoff, openAgentConnections),
      ]
    },
    dropLayer(sourceId, targetId, zone) {
      if (sourceId === targetId || editor.isTransactionActive()) return
      const current = editor.getScene().layers
      const targetIndex = current.findIndex(layer => layer.id === targetId)
      const target = current[targetIndex]
      const scope = layerIsolation.contentScope
      if (!target || target.locked || !current.some(layer => layer.id === sourceId)
        || (scope && (!scope.has(sourceId) || !scope.has(targetId)))) return
      if (zone === 'into') { void groupLayersByDrop(sourceId, targetId); return }
      moveLayerInTree(sourceId, target.parentId, targetIndex + (zone === 'after' ? 1 : 0))
    },
  }
  const showDesktopTools = desktop && !detail.session && graphicsOpen
  // ── Render ───────────────────────────────────────────────────────────────
  return (
    <div data-desktop-ui={desktop ? '' : undefined} className={`flex min-w-0 flex-col h-dvh text-gray-200 overflow-hidden ${desktop ? 'desktop-shell' : 'bg-gray-950'}`}>

      <DiagnosticConsentPrompt visible={displayAvailable && releaseNotes.isReady && !welcome.isOpen && !releaseNotes.isOpen} />
      <EditorAnalyticsConsentPrompt visible={displayAvailable && releaseNotes.isReady && !welcome.isOpen && !releaseNotes.isOpen} />

      <ImportActivityBar activeCount={importActiveCount} settlingCount={importSettlingCount}
        label={importLabel} progress={importProgress} onCancel={cancelImports} />
      {modelTransferStatus && <div role="status" className="flex items-center gap-3 bg-slate-800 px-3 py-2 text-xs">
        <p className="min-w-0 max-h-24 overflow-auto break-words">{modelTransferStatus}</p>
        {!modelTransferBusy && <button type="button" className="ml-auto" onClick={() => setModelTransferStatus('')}>Dismiss</button>}
      </div>}

      {desktop && <DesktopHeader active={welcome.isOpen ? 'home' : editing2d ? 'graphics' : desktopMode}
        name={detail.session?.layer.name ?? scene.composition.id} onChange={changeDesktopWorkspace}
        project={projects.project?.name} projectDirty={projects.dirty} onShowProject={revealProjectTree} onShowViewports={graphicsOpen && !detail.session ? showGraphicsGallery : undefined}
        status={<LocalRecoveryStatus status={recovery} sessionId={sessionIdentity.id} history={editor.committedHistory} budget={editor.historyBudget} />}
        menu={{ file: fileMenuProps, detailOpen: !!detail.session || textureEditing, modelDetail: !!detail.session?.animation, compositionOpen: graphicsOpen,
          importItems: desktopMode === '3d' && !editing2d
            ? [editorMenuAction('3D Model or Scene…', () => void importDesktopScene(), projectSceneCommandsBlocked || modelTransferBusy)] : [],
          viewportLabel: editing2d ? '2D Graphics' : desktopMode === 'game' ? 'Game' : '3D Modeling',
          viewportItems: editing2d ? [
            editorMenuAction('New 2D Viewport…', scenes2D.create, projectSceneCommandsBlocked || !scenes2D.canCreate),
            editorMenuAction('Viewports', showGraphicsGallery),
          ] : desktopMode === '3d' ? [
            editorMenuAction('New 3D Viewport…', createDesktopModel, projectSceneCommandsBlocked),
            editorMenuAction('Open GLB / glTF', importDesktopModel, projectSceneCommandsBlocked),
          ] : [],
          onShowDocs: () => setShowHelperDocs(true),
          projectItems: [
            editorMenuAction('New Project…', () => showProjectCenter(), projects.busy),
            editorMenuAction('Open Project Folder…', projects.openFolder, projects.busy),
            editorMenuAction('Reload Project from Disk…', projects.reload, !projects.project || projects.busy),
            editorMenuAction('Save Project', saveFolderProject, projects.busy),
            editorMenuAction('Save as Folder Project…', () => showProjectCenter(true), projects.busy),
            editorMenuAction('Save Project Version', () => projects.save(true), !projects.project || projects.busy),
          ],
          windows: [
            { label: 'Workspace', items: [
              ...(!graphicsOpen ? [editorMenuAction((projectTreeInGallery && !detail.session ? showModelProjectTree : showProjectDrawer) ? 'Hide Project' : 'Show Project', revealProjectTree)] : []),
              editorMenuAction('Settings…', () => setShowDesktopSettings(true)),
              editorMenuAction('Helper Docs', () => setShowHelperDocs(true)),
            ] },
            ...(graphicsOpen ? dockWindowSections({ layout: dock.layout, registry: panelRegistry, panels: panelWindows,
              show: dock.dispatchRestorePanel, hide: id => { dismissFloating(id); dock.dispatchClosePanel(id) },
              reset: () => { setFloatingPanels({}); dock.resetLayout() },
              animation: () => { setFloatingPanels({}); dock.applyLayoutPreset(defaultLayout({ assetsOnLeft: true, preset: 'animation' })) },
              required: REQUIRED_DESKTOP_2D_PANELS }) : []),
            ...(desktopMode === 'game' ? gameDock.windowSections : []),
          ],
          edit: desktopMode === 'game' ? [
            editorMenuAction('Undo', undoGame, gamePreviewActive || !gameWorkspace?.past.length),
            editorMenuAction('Redo', redoGame, gamePreviewActive || !gameWorkspace?.future.length),
          ] : graphicsOpen || desktopMode === '3d' ? [
            editorMenuAction('Undo', undo, !canUndo), editorMenuAction('Redo', redo, !canRedo),
            ...(graphicsOpen && !detail.session ? [
              { ...editorMenuAction('Cut', cutSelectedLayers, !selectedLayerId), shortcut: '⌘X' },
              { ...editorMenuAction('Copy', copySelectedLayers, !selectedLayerId), shortcut: '⌘C' },
              { ...editorMenuAction('Paste', pasteLayers, !hasClipboard), shortcut: '⌘V' },
              { ...editorMenuAction('Duplicate', duplicateSelectedLayer, !selectedLayerId), shortcut: '⌘D' },
              editorMenuAction('Delete', deleteSelectedLayers, !selectedLayerId),
              editorMenuAction('Clone Tool…', openCloneModal, !selectedLayerId || projectSceneCommandsBlocked),
              { ...editorMenuAction('Array Tool…', openArrayModal, !selectedLayerId || projectSceneCommandsBlocked), shortcut: '⇧⌘A' },
              editorMenuAction('Array Along Path…', () => openArrayModal('path'), !selectedLayerId || projectSceneCommandsBlocked),
              editorMenuAction('Array Grid…', () => openArrayModal('grid'), !selectedLayerId || projectSceneCommandsBlocked),
              editorMenuAction('Mirror Tool…', () => openArrayModal('mirror'), !selectedLayerId || projectSceneCommandsBlocked),
            ] : []),
          ] : [],
          game: desktopMode === 'game' ? gameDock.gameSections : undefined,
          create: desktopMode === 'game' ? gameDock.createSections
            : graphicsOpen ? desktopCreateSections(addContextItem)
            : desktopMode === '3d' ? [{ label: '3D scenes', items: [
              editorMenuAction('New 3D scene', createDesktopModel, importActiveCount > 0),
              editorMenuAction('Open GLB / glTF', importDesktopModel, importActiveCount > 0),
            ] }] : [],
          tools: graphicsOpen ? [...([['Select', 'select'], ['Pan', 'pan'], ['Pen', 'pen'], ['Move', 'move'], ['Rotate', 'rotate'],
            ['Scale', 'scale'], ['Anchor / Pivot', 'anchor'], ['Texture', 'texture']] as const)
            .map(([label, mode]) => editorMenuAction(label, () => activateViewportTool(viewportTools, mode))),
            editorMenuAction('Viewport Helpers…', () => dock.dispatchRestorePanel('viewportHelpers', 'properties'))] : [],
        }} />}

      {desktop && projects.diskConflict && <div className="desktop-surface flex shrink-0 flex-wrap items-center gap-2 border-b px-3 py-2 text-xs">
        <p role="alert" className="break-words text-amber-200">{projects.diskConflict}</p>
        <div role="group" aria-label="Project save conflict" className="flex flex-wrap gap-2">
          <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={projects.reload}>Reload Project from Disk…</button>
          <button type="button" className="desktop-project-button" disabled={projects.busy} onClick={() => showProjectCenter(true)}>Save as Folder Project…</button>
        </div>
      </div>}

      {/* ── Toolbar ────────────────────────────────────────────────── */}
      {detail.session?.animation ? <ModelDetailHeaderHost desktop={desktop} name={detail.session.layer.name} fileMenu={desktop ? undefined : <FileMenu {...fileMenuProps} detailEditing />} /> : graphicsOpen && <header ref={detailHeaderRef} aria-hidden={detail.session ? true : undefined} data-panel="canvas" className={`flex min-w-0 flex-nowrap items-center gap-2 px-3 py-2 border-b shrink-0 ${desktop ? 'desktop-surface desktop-composition-toolbar' : 'border-gray-700 bg-gray-900'}`} data-testid="editor-toolbar">
        {!desktop && <FileMenu {...fileMenuProps} />}
        {!desktop && <button type="button" disabled={editor.isTransactionActive()||!!detail.session||isPlaying} className="px-3 py-1.5 text-xs rounded border border-gray-600 bg-gray-800 text-sky-200" onClick={() => setTextureWorkspace({ document: editor.getDocumentSignal() })}>Texture View</button>}

        <MCPConnection ref={agentConnection} {...mcp} />
        <div className="w-px h-6 bg-gray-700 mx-1" />

        {desktop ? <input aria-label="Composition name" value={fileMenuProps.filename} onChange={event => fileMenuProps.onRename(event.target.value)}
          className="min-w-0 max-w-40 flex-1 rounded border border-[var(--desktop-line)] bg-[var(--desktop-bg)] px-2 py-1.5 text-xs" />
          : <><ToolGroup {...viewportTools} /><div className="w-px h-6 bg-gray-700 mx-1" />
            <span className="text-blue-400 text-base">🎬</span><span className="font-semibold text-xs text-gray-100">Chorono</span></>}

        <button
          onClick={() => setShowCompModal(true)}
          title="Canvas size & framerate"
          className="px-2 py-1.5 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-300 font-mono"
        >
          {scene.composition.width}×{scene.composition.height}
        </button>

        {/* Undo / Redo */}
        {!desktop && <><button
          onClick={undo}
          disabled={!canUndo}
          title="Undo (Cmd+Z)"
          className="px-2 py-1.5 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-300
                     disabled:opacity-40 disabled:cursor-not-allowed"
        >↶</button>
        <button
          onClick={redo}
          disabled={!canRedo}
          title="Redo (Cmd+Shift+Z)"
          className="px-2 py-1.5 text-xs rounded bg-gray-700 hover:bg-gray-600 text-gray-300
                     disabled:opacity-40 disabled:cursor-not-allowed"
        >↷</button></>}

        <span className="hidden 2xl:inline text-xs text-gray-500 font-mono ml-auto whitespace-nowrap">
          {scene.composition.width}×{scene.composition.height}
          {' · '}{scene.layers.length} layers
          {' · '}{scene.timelines.length} timelines
        </span>

        {/* File versioning: choose folder + auto-save + timestamped snapshots */}
        <div className="ml-auto shrink-0 2xl:ml-0">{!desktop && <LocalRecoveryStatus status={recovery} sessionId={sessionIdentity.id} history={editor.committedHistory} budget={editor.historyBudget} />}</div>
        <ProjectMenu
          sessionInfo={{id:sessionIdentity.id,undo:editor.committedHistory.past.length,redo:editor.committedHistory.future.length}}
          mounted={fileVersioning.mounted}
          state={fileVersioning.state}
          directoryName={fileVersioning.directoryName}
          lastSavedAt={fileVersioning.lastSavedAt}
          snapshotCount={fileVersioning.snapshotCount}
          isSupported={fileVersioning.isSupported}
          onPickDirectory={fileVersioning.pickDirectory}
          onSaveSnapshot={fileVersioning.saveSnapshotNow}
          onSaveSceneJson={saveSceneJson}
          onCopySceneJson={copySceneJson}
          onInspectJson={() => setShowJson(true)}
          exports={{ onExportRuntime: exportRuntimeJson, onExportImage: () => setShowRasterExport(true),
            onExportLottie: () => setLottieExportFormat('json'),
            onExportDotLottie: () => setLottieExportFormat('package'),
            onExportAfterEffects: () => setLottieExportFormat('after-effects'),
            onExportSvg: () => setShowSvgExport(true),
            onExportSequence: () => setShowSequenceExport(true),
            onRender: () => setShowRenderSettings(true),
            onExportHtml: exportSceneHtml, onExportWebPlayer: exportWebPlayerJson }}
        />

        <InteractivePreviewButton layers={scene.layers} active={manualPreview}
          onToggle={() => { if (!editor.isTransactionActive()) setManualPreview(value => !value) }} />
      </header>}

      {/* ── Dockable work area ─────────────────────────────────────── */}
      <DockDragProvider onDrop={dock.dispatchDrop} onFloat={desktop ? (id, point, target) => {
        if (id === 'canvas' || (target && (target.edge !== 'center' || target.leafId !== findLeafOfPanel(visibleDock, 'canvas')?.id))) return false
        setFloatingPanels(current => ({ ...current, [id]: { x: point.x - 70, y: point.y - 14 } }))
        return true
      } : undefined}>
        <GradientPreviewProvider>
        <DesktopViewportToolDock tools={showDesktopTools ? viewportTools : undefined}>
        <div ref={dockContainerRef} data-workbench-area className="min-w-0 flex-1 min-h-0 relative">
          <div ref={detailBackgroundRef} className="h-full min-h-0" aria-hidden={hideMainDock || undefined}
            style={{ visibility: hideMainDock ? 'hidden' : undefined }}>
          {!fullscreenCanvas && <DockOuterEdges containerRef={dockContainerRef} />}
          {(() => {
            const renderGeometryPanel = (view?: 'tools' | 'modifiers') => <SplineToolsPanel contained booleanPreview={booleanPreview} showBooleanPreview={!splineEdit.active || booleanPreview.active}
                  lineDrawing={toolMode === 'spline-draw' && splineDrawKind === 'line' ? { autoClose: splineDrawingPreferences.autoClose, onAutoClose: splineDrawingPreferences.setAutoClose } : undefined}>
                <NumericPropertyProvider scene={scene} layerId={selectedLayerId ?? undefined} dispatch={dispatchCommand} getScene={editor.getScene}
                  isTransactionActive={editor.isTransactionActive} timeMs={currentTimeMs} timelineId={selectedTlId ?? undefined} frame={frame} externalTime={expressionAuthoringClock}>
                <GeometryEditPanel onEditMeshTexture={openProjectTexture} quickSelection={activeQuickStackTarget} onEditEffect={editLayerEffect}
                  onQuickSelect={selection => setQuickStackTarget(selection && selectedLayerId ? { ...selection, layerId: selectedLayerId } : undefined)}
                  view={view} onModifierPreview={view === 'modifiers' ? setModifierPreview : undefined} key={selectedLayerId ?? 'none'} layer={selectedLayer} selectedPointId={splineEdit.mode === 'point' ? splineEdit.ids[0] ?? null : null}
                  editMode={geometryEdit} viewportProjection={editor.viewportProjection} spatialTimelineId={selectedTlId??undefined}
                  spatialKeyTimeMs={expressionAuthoringClock?.timelineId===selectedTlId?expressionAuthoringClock.localTimeMs:currentTimeMs}
                  onSelectSpatialVertices={ids=>{if(selectedLayer?.mesh2d)setMeshSelection({layerId:selectedLayer.id,mode:'point',ids,topologyHash:selectedLayer.mesh2d.geometry.topology.topologyHash,modifierId:null,selected:ids.length,vertices:selectedLayer.mesh2d.geometry.topology.vertexIds.length,edges:0,faces:0,quads:0})}}
                  skinPaint={skinPaint} onSkinPaint={setSkinPaint}
                  meshSelection={meshSelection} pivot={editPivot} setPivot={setEditPivot} componentFrame={transformSpace} editTime={currentTimeMs} editOverrides={frame.overrides}
                  onSplineSourceBaked={id => splineEdit.focusResult({ layerId: id, mode: 'object' })}
                  selectedIds={Array.from(isolatedSelectedIds)} conversionDisabled={isPlaying || manualPreview || !!detail.session}
                  splineModeControls={<SplineModeControls controller={splineEdit} editActive={geometryEdit.active} onExit={exitGeometryEditLevel}
                    disabled={modifierOutputReadOnly(selectedLayer) || isPlaying || manualPreview || !!detail.session || !!selectedLayer?.locked || !!selectedLayer?.hidden || !!selectedLayer?.frozen || !!selectedLayer?.instanceOf} />}
                  selectedPointIds={splineEdit.mode === 'point' ? splineEdit.bank.point : []}
                  selectedObjectIds={splineEdit.mode === 'object' ? splineEdit.bank.object : []}
                  selectedContourIds={splineEdit.mode === 'object' ? Array.from(new Set(splineEdit.bank.object.flatMap(id => selectedLayer?.spline?.subShapes[id]?.contourIds ?? []))) : []}
                  getScene={editor.getScene} getRevision={editor.getRevision} getDocumentSignal={editor.getDocumentSignal}
                  isTransactionActive={editor.isTransactionActive} dispatchCommand={dispatchCommand}
                  onSelectLayer={id => selectLayer(id)} onClearPoint={splineEdit.clear} onLayerChange={updateLayer}
                  splineSourceSettings={selectedLayer?.spline && !selectedLayer.booleanResultFor && splineEdit.layerId === selectedLayer.id ? (
                    <SplineEditInspector pivot={editPivot} setPivot={setEditPivot} componentFrame={transformSpace} tangentClipboard={splineTangentClipboard} modeControls={false} layer={selectedLayer} controller={splineEdit} getScene={editor.getScene} dispatchCommand={dispatchCommand}
                          outline={splineOutline} band={splineBand}
                          chamfer={splineChamfer}
                          fillet={splineFillet}
                          overrides={frame.overrides} disabled={isPlaying || manualPreview || !!detail.session}
                          timeMs={currentTimeMs} onSelectLayer={selectLayer} isTransactionActive={editor.isTransactionActive}
                          drawingLine={toolMode === 'spline-draw' && splineDrawKind === 'line'} autoClose={splineDrawingPreferences.autoClose} onAutoClose={splineDrawingPreferences.setAutoClose}
                          onBeginAttach={() => { setSplineDrawKind(null); setSplineDrawTargetId(null); setSplineContinuationPointId(null); setToolMode('select'); setPanMode(false) }}
                          onDraw={(kind, endpointId) => armSplineDrawing(kind, selectedLayer.id, endpointId)} />
                  ) : undefined} />
                </NumericPropertyProvider></SplineToolsPanel>
            const registry = makeRegistry([
              ...(desktop ? [{
                id: 'projectTree', title: 'Project',
                render: () => renderDesktopProjectTree(),
              }] : []),
              ...(!desktop ? [{
                id: 'layers', title: 'Layers',
                render: () => (
                  <LayerPanel layerScope={layerIsolation.contentScope}
                    layers={scene.layers}
                    selectedId={selectedLayerId}
                    selectedIds={selectedLayerIds}
                    onSelect={selectLayer}
                    onSelectLayers={replaceLayerSelection}
                    onIsolateSelection={() => layerIsolation.enter(Array.from(selectedLayerIds.size ? selectedLayerIds : selectedLayerId ? [selectedLayerId] : []))}
                    onExitIsolation={layerIsolation.exit} isolationActive={layerIsolation.active}
                    onEditContent={openItemDetail}
                    onSplineEditMode={enterSplineEditMode}
                    onEditOperation={id => booleanOwner(scene, id) ? editBooleanOperation(id) : undefined}
                    isBooleanMember={id => !!booleanOwner(scene, id)}
                    onIsolateLayers={layerIsolation.enter}
                    onAdd={addLayer}
                    activeAddKind={shapeCreation.kind}
                    getDocumentSignal={editor.getDocumentSignal}
                    onAddImage={addImageLayerFromFile}
                    onAddVideo={addVideoLayerFromFile}
                    onImportSvg={importSvgFile}
                    onImportModel={file => { void importAnyFile(file) }}
                    onAddAudio={addAudioLayerFromFile}
                    onDelete={deleteLayer}
                    onDeleteLayers={deleteLayers}
                    onReorder={reorderLayer}
                    onMoveInTree={moveLayerInTree}
                    onGroupWith={groupLayersByDrop}
                    onGroupSelected={groupSelected}
                    onUngroupLayer={ungroupLayer}
                    onToggleFlag={toggleLayerFlag}
                    onApplyStagger={applyStaggeredPreset}
                    onRename={renameLayer}
                    timelineLayerIds={selectedTimelineForGhost?.layerIds}
                    onToggleInTimeline={(layerId) => {
                      if (!selectedTlId) return
                      const tl = scene.timelines.find((t) => t.id === selectedTlId)
                      if (!tl || tl.layerIds === undefined) return
                      const cmd = tl.layerIds.includes(layerId)
                        ? makeRemoveLayerFromTimelineCmd(selectedTlId, layerId)
                        : makeAddLayerToTimelineCmd(selectedTlId, layerId)
                      dispatchCommand(cmd)
                    }}
                    onDuplicate={(layerId) => cloneSourceIds(selectedLayerIds.has(layerId) ? selectedCloneIds() : [layerId])}
                    onAgentHandoff={handleAgentHandoff}
                    onAgentConnections={openAgentConnections}
                  />
                ),
              }] : []),
              {
                id: 'sceneExplorer', title: 'Scene Explorer',
                render: () => (
                  <SceneExplorerPanel layerScope={layerIsolation.contentScope}
                    layers={scene.layers}
                    timeline={selectedTimelineForGhost}
                    selectedId={selectedLayerId}
                    selectedIds={selectedLayerIds}
                    onSelect={(id, shift, meta) => selectLayer(id, shift || meta)}
                    onSelectLayers={replaceLayerSelection}
                    onPickLayer={id => pivotPicking.choose(id) || pickSplineToAttach(id)}
                    onRename={renameLayer}
                    onToggleFlag={toggleLayerFlag}
                    onMoveInTree={moveLayerInTree}
                    onGroupWith={groupLayersByDrop}
                    onSetSubtreeFlag={(roots, field, value) => {
                      const command = makeSetSubtreeFlagCmd(editor.getScene(), roots, field, value)
                      if (command) dispatchCommand(command)
                    }}
                    onClearSelection={() => selectLayer(null)}
                    onAgentHandoff={handleAgentHandoff}
                    onAgentConnections={openAgentConnections}
                    contextHandlers={sceneLayerMenu}
                    onFreezeSelection={() => {
                      const ids = Array.from(selectedLayerIds.size > 0
                        ? selectedLayerIds
                        : selectedLayerId ? [selectedLayerId] : [])
                      if (ids.length > 0) dispatchCommand(makeBulkUpdateLayersCmd(ids, { frozen: true }, 'Freeze'))
                    }}
                    onUnfreezeSelection={() => {
                      const ids = Array.from(selectedLayerIds.size > 0
                        ? selectedLayerIds
                        : selectedLayerId ? [selectedLayerId] : [])
                      if (ids.length > 0) dispatchCommand(makeBulkUpdateLayersCmd(ids, { frozen: false }, 'Unfreeze'))
                    }}
                    isLayerAnimated={(layer) => {
                      const tl = selectedTimelineForGhost
                      if (!tl) return false
                      const prefix = `layers.${layer.id}.`
                      return tl.tracks.some((t) => t.target.startsWith(prefix) && t.keyframes.length > 0)
                    }}
                    doesLayerHaveEffects={(layer) =>
                      (layer.effectsChain?.length ?? 0) > 0 || (layer.masks?.length ?? 0) > 0
                    }
                  />
                ),
              },
              {
                id: 'canvas', title: 'Canvas', closable: !desktop,
                render: () => (
                  <div className="h-full min-h-0 flex flex-col">
                    <LayerIsolationBar count={layerIsolation.roots.length} onExit={layerIsolation.exit} />
                    <div className="flex flex-1 min-h-0 min-w-0"><SceneCanvas showMotionPathByDefault={desktop && desktopMotionPath}
                    onMotionPathVisibilityChange={desktop ? updateDesktopMotionPath : undefined}
                    recordDuringPlayback={recordingViewport}
                    onQuickAppearanceChange={(quickAppearance || activeQuickStackTarget) && !hideMainDock && !welcome.isOpen ? updateLayer : undefined}
                    viewportHelpersHost={viewportHelpersHost}
                    onAddEffect={addLayerEffect} onEditEffect={editLayerEffect} onEditMask={editLayerMask} quickStackTarget={activeQuickStackTarget}
                    onClearQuickStackTarget={() => setQuickStackTarget(undefined)}
                    arrayAuthoring={arrayAuthoring}
                    imageActions={desktop ? imageActions : undefined}
                    onEditLayerImage={desktop ? openLayerTexture : undefined}
                    onAssetImageDrop={desktop ? placeOrAssignImage : undefined}
                    onProjectAssetDrop={desktop ? (item, point, layerId) => {
                      const project = projects.project
                      if (!project || item.projectKey !== project.key) return
                      if ('assetId' in item) {
                        const asset = editor.getCommittedScene().assets.find(source => source.id === item.assetId)
                        if (asset) placeOrAssignImage(asset, point, layerId)
                        return
                      }
                      const file = findProjectAsset(projects.tree, item.path)
                      if (!file) return
                      if (!layerId || !isStaticImageFileName(file.name)) {
                        projects.importAsset(file, media => importAnyFile(media, {
                          viewportDrop: point, timelineId: selectedTlId || undefined, startMs: timelineAuthoring.localTimeMs,
                        }))
                        return
                      }
                      try {
                        const source = editor.getCommittedScene()
                        const expected = imagePaintTargetSignature(source, layerId)
                        const document = editor.getDocumentSignal()
                        const identity = new TextEncoder().encode(JSON.stringify([project.id, file.path]))
                        void crypto.subtle.digest('SHA-256', identity).then(async digest => {
                          if (document.aborted || editor.getDocumentSignal() !== document) return
                          const assetId = 'project_image_' + Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
                          if (editor.getCommittedScene().assets.some(asset => asset.id === assetId)) {
                            if (imagePaintTargetSignature(editor.getCommittedScene(), layerId) !== expected) throw new Error('The target paint changed during the drop.')
                            imageActions.assign(layerId, assetId)
                          } else projects.importAsset(file, async media => {
                            const result = await importPaintImage(media, layerId, { assetId, expected })
                            if (result && !document.aborted) selectLayer(layerId)
                          })
                        }).catch(error => { if (!document.aborted) toast.warning('Could not assign image', { detail: String(error) }) })
                      } catch (error) { toast.warning('Could not assign image', { detail: (error as Error).message }) }
                    } : undefined}
                    shapePlacementLayer={shapeCreation.template}
                    shapePlacementHint={shapeCreation.hint}
                    onShapePlacementComplete={shapeCreation.complete}
                    scene={scene} displayScene={layerIsolation.scene} modifierPreviewScene={isPlaying || manualPreview ? undefined : surfacePreviewScene}
                    pivotPicking={pivotPicking}
                    ikDiagnostics={frame.ikDiagnostics}
                    onRigDragPreview={frame.ikDiagnostics.size || rigDragOverrides.size ? setRigDragOverrides : undefined}
                    physicsOverlay={physicsViewportOverlay}
                    onPhysicsBondSelect={bondId => setPhysicsViewportOverlay(previous => ({
                      ...previous,
                      selectedBondId: bondId,
                    }))}
                    onEditContent={openItemDetail} onIsolateContent={layerIsolation.enter}
                    editor={editor}
                    getShortcutContext={getShortcutContext}
                    timeMs={currentTimeMs}
                    selectedLayerId={isolatedPrimaryId}
                    textEditRequestId={textEditRequestId}
                    onTextEditRequestDone={() => setTextEditRequestId(null)}
                    selectedLayerIds={isolatedSelectedIds}
                    assets={assetCache}
                    onSelectLayer={selectLayer}
                    onPickSurfaceSource={surfaceSourcePick?.document === importDocument && surfaceSourcePick.layerId === selectedLayerId ? ids => {
                      const id = ids.find(candidate => candidate !== surfaceSourcePick.layerId && scene.layers.some(layer =>
                        layer.id === candidate && (surfaceSourcePick.particle ? layer.type === 'particleEmitter' : layer.type !== 'audio')))
                      if (id) { setPickedSurfaceSource({ layerId: surfaceSourcePick.layerId, sourceId: id }); setSurfaceSourcePick(undefined) }
                    } : undefined}
                    onSelectLayers={ids => replaceLayerSelection(ids, ids[0])}
                    onAgentHandoff={handleAgentHandoff}
                    onAgentConnections={openAgentConnections}
                    overrides={frame.overrides}
                    paramValues={frame.paramValues}
                    previewMode={!!runtime.segmentState || manualPreview}
                    isPlaying={isPlaying}
                    onLayerClickInPreview={(layerId) =>
                      runtime.fireEvent({ type: 'click', layerId })
                    }
                    onLayerDragInPreview={(layerId, phase, dx, dy, progress) => {
                      const evtType =
                          phase === 'start' ? 'dragStart'
                        : phase === 'end'   ? 'dragEnd'
                        : 'dragMove'
                      runtime.fireEvent({ type: evtType, layerId, dx, dy, progress })

                      const layer = scene.layers.find(l => l.id === layerId)
                      const cfg = layer?.dragConfig

                      // 🎬 Scrub a timeline — drag controls its playhead.
                      //    Author normal keyframe animations; drag becomes the
                      //    timeline cursor. Used for "drag this box down →
                      //    text blur ramps up" style interactions.
                      if (cfg?.scrubsTimeline) {
                        const tl = scene.timelines.find(t => t.id === cfg.scrubsTimeline)
                        if (tl) {
                          // Pause regular playback at drag start so the user's
                          // scrub isn't fighting the autoplay clock.
                          if (phase === 'start' && isPlaying) handlePlayToggle()
                          handleSeek(progress * tl.durationMs)
                        }
                      }

                      // Auto-set parameter when configured on the layer
                      if (cfg?.setsParameter && phase === 'move') {
                        runtime.setParamOverride(cfg.setsParameter, progress)
                      }
                    }}
                    panMode={toolMode === 'pan'}
                    onPanModeChange={setPanMode}
                    toolMode={toolMode}
                    onToolModeChange={setToolMode}
                    splineDrawKind={splineDrawKind}
                    splineAppendTargetId={splineDrawTargetId}
                    splineContinuationPointId={splineContinuationPointId}
                    splineAutoClose={splineDrawingPreferences.autoClose}
                    onDrawSplineLine={(targetId, endpointId) => {
                      if (editor.isTransactionActive()) return
                      selectLayer(targetId)
                      armSplineDrawing('line', targetId, endpointId)
                    }}
                    onSplineDrawCommit={result => {
                      setSplineDrawKind(null); setToolMode('select'); setSplineDrawTargetId(null); setSplineContinuationPointId(null)
                      if (result) setPendingSplineResult(result)
                    }}
                    splineEdit={splineEdit}
                    geometryEditActive={geometryEdit.active}
                    onExitGeometryEdit={exitGeometryEditLevel}
                    geometryEditMode={geometryEdit.mode}
                    onEnterGeometryEdit={enterGeometryEditLevel}
                    editPivot={editPivot} meshSelection={meshSelection} onMeshSelectionChange={setMeshSelection}
                    skinPaint={!isPlaying && skinPaint?.layerId === selectedLayerId ? skinPaint : null}
                    onOpenSplineTools={openSplineTools}
                    booleanPreview={booleanPreview.result}
                    outlinePreview={splineBand.worldResult ?? splineOutline.result}
                    splineTangentClipboard={splineTangentClipboard}
                    splineToolActions={splineEditTools({ layer: selectedLayer, scene, mode: splineEdit.mode, active: splineEdit.active, disabled: isPlaying || manualPreview || !!detail.session, busy: editor.isTransactionActive(), controllers: { band: splineBand, offset: splineOutline, chamfer: splineChamfer, fillet: splineFillet }, onOpen: openSplineTools })}
                    chamferPreview={splineChamfer.result}
                    filletPreview={splineFillet.result}
                    onEditOperation={editBooleanOperation}
                    onBooleanPreview={booleanPreview.targets.length >= 2 && !booleanPreview.disabled ? () => { booleanPreview.open(); openSplineTools() } : undefined}
                    snap={snap}
                    onSelectByGeometry={(ids, mode) => {
                      const incoming = new Set(ids)
                      setLayerSelection(previous => combineLayerSelection(previous, incoming, mode))
                    }}
                    selectionContainMode={selectionContainMode}
                    selectionStyle={selectionStyle}
                    transformSpace={transformSpace}
                    fullscreen={fullscreenCanvas}
                    onToggleFullscreen={() => setFullscreenCanvas((v) => !v)}
                    onAfterLayerCommit={autoKeyChangedProps}
                    onAfterCloneDrag={rememberDuplicatePattern}
                    buildLayerCommitCommands={viewportKeyCommands}
                    ghostSettings={ghostSettings}
                    selectedTimeline={selectedTimelineForGhost}
                    selectedKeyframeIds={selectedKfIds}
                    onSelectKeyframes={setSelectedKfIds}
                    onSeekKeyframe={handleSeek}
                    onMotionEditingChange={setMotionKeyEditing}
                    motionControlsHost={motionControlsHost}
                    onOpenMotionControls={() => dock.dispatchRestorePanel('motionKeys', 'properties')}
                    onEditMotionTiming={(layerId) => {
                      selectLayer(layerId)
                      revealTimelineProperty('all')
                      const leaf = findLeafOfPanel(dock.layout, 'timeline')
                      if (leaf) dock.dispatchTab(leaf.id, 'timeline')
                    }}
                    pathPickMode={pathPickMode}
                    onAssignPath={(targetId, pathId) => {
                      assignMotionPathToLayer(targetId, pathId)
                      setPathPickMode(null)
                    }}
                    onExitPathPickMode={() => setPathPickMode(null)}
                    menuHandlers={{
                      addLayer: addContextItem,
                      cut:        cutSelectedLayers,
                      copy:       copySelectedLayers,
                      paste:      pasteLayers,
                      canPaste:   hasClipboard,
                      duplicate:  duplicateSelectedLayer,
                      group:      groupSelected,
                      ungroup:    id => { void ungroupLayer(id ?? selectedLayerId ?? '') },
                      canUngroup: selectedLayer?.type === 'group',
                      deleteLayer: () => deleteLayers(Array.from(selectedLayerIds.size ? selectedLayerIds : selectedLayerId ? [selectedLayerId] : [])),
                      animateProperty: (propPath: string) =>
                        selectedLayerId && keyframeSelectedLayers([propPath]),
                      alignLeft:   () => alignSelected('left'),
                      alignCenter: () => alignSelected('centerX'),
                      alignRight:  () => alignSelected('right'),
                      alignTop:    () => alignSelected('top'),
                      alignMiddle: () => alignSelected('middle'),
                      alignBottom: () => alignSelected('bottom'),
                      // BL-67 — Pick mode: next path clicked on canvas becomes this layer's motion guide.
                      assignMotionPath: selectedLayerId
                        ? () => setPathPickMode({ targetLayerId: selectedLayerId })
                        : undefined,
                      // BL-24 fix: Convert to Spline shape nesnelerinde gösterilmez.
                      // Shape'ler parametrik kalmalı; spline dönüşümü gerekirse ileride
                      // sadece bezierPath layer'ı için ayrı bir akış olur.
                      convertToSpline: () => convertSelectedGeometry('spline'),
                      convertToMesh2D: () => convertSelectedGeometry('mesh2d'),
                      // BL-73 Sprint 6 — Text → editable spline glyph outlines.
                      convertTextToSpline: selectedLayer?.type === 'text' ? convertTextToSpline : undefined,
                      // BL-59 — Clone & Array context-menu entries
                      cloneQuick:    cloneQuick,
                      cloneSettings: openCloneModal,
                      arraySettings: openArrayModal,
                      selectAllInArray: (layerId: string) => {
                        const siblings = getSiblingsInArray(layerId)
                        if (siblings.length <= 1) return
                        replaceLayerSelection(siblings, layerId)
                        toast.info(`Selected ${siblings.length} layers in array`)
                      },
                      isLayerInArray: (layerId: string) =>
                        Boolean(layerMetaById[layerId]?.arrayGroupId),
                      cloneAlignToSelected: (sourceId: string) => {
                        const source = scene.layers.find((l) => l.id === sourceId)
                        if (!source) return
                        const targets = scene.layers.filter(
                          (l) => l.id !== sourceId && selectedLayerIds.has(l.id),
                        )
                        if (targets.length === 0) {
                          toast.warning('Select target layers first (Shift+click to add).')
                          return
                        }
                        const cmd = makeCloneAlignCmd({
                          source,
                          targets,
                          options: defaultCloneAlignOptions(),
                          timeline: getActiveTimeline(),
                          allLayers: scene.layers,
                        })
                        dispatchCommand(cmd)
                        toast.success(
                          `Cloned "${source.name}" to ${targets.length} target${
                            targets.length === 1 ? '' : 's'
                          }`,
                        )
                      },
                      bakeRepeater: (repeaterId: string) => {
                        const repeater = scene.layers.find((l) => l.id === repeaterId)
                        if (!repeater || repeater.type !== 'repeater' || !repeater.repeater) return
                        const source = scene.layers.find((l) => l.id === repeater.repeater!.sourceLayerId)
                        if (!source) {
                          toast.error('Repeater source layer not found')
                          return
                        }
                        const cmd = makeBakeRepeaterCmd(repeater, source)
                        if (!cmd) return
                        dispatchCommand(cmd)
                        toast.success(`Baked "${repeater.name}" — ${repeater.repeater.count} layers`)
                      },
                    }}
                  /></div></div>
                ),
              },
              {
                id: 'stateMachine', title: 'State Machine',
                render: () => (
                  <StateMachinePanel key={activeGameMachineSource?.request} scene={scene} editor={editor} runtime={runtime}
                    initialMachineId={activeGameMachineSource?.machineId} />
                ),
              },
              {
                id: 'properties', title: 'Properties',
                render: () => (
                  <div className="flex flex-col h-full bg-gray-900 overflow-hidden">
                    {(selectedLayer?.type === 'spline' || selectedLayer?.type === 'mesh2d') && <div className="mx-3 mt-2 grid gap-2">
                      <button type="button"
                        onClick={() => dock.dispatchRestorePanel('geometryEdit')}
                        className="min-h-9 rounded border border-blue-600 px-3 py-2 text-left text-xs text-blue-200 transition-colors hover:bg-blue-900/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400">
                        Open Edit
                      </button>
                      {selectedMeshTexture&&<button type="button" onClick={()=>openProjectTexture(selectedMeshTexture,selectedLayer.id)}
                        className="min-h-9 rounded border border-gray-600 px-3 text-left text-xs text-sky-200 focus-visible:outline focus-visible:outline-blue-300">
                        Edit texture
                      </button>}
                    </div>}
                    {canCreateShapeBoundaryMesh2D(selectedLayer ?? undefined) && <div className="mx-3 mt-2 grid gap-2">
                      <button type="button"
                        onClick={createMesh2DFromShape}
                        className="min-h-9 rounded border border-cyan-700 bg-cyan-950/20 px-3 py-2 text-left text-xs font-medium text-cyan-200 transition-colors hover:bg-cyan-900/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400">
                        Create Mesh2D from closed shape
                      </button>
                    </div>}
                    <PropertiesPanel
                      surfaceMask={surfaceMask}
                      onPickSurfaceSource={(layerId, particle) => setSurfaceSourcePick({ layerId, particle, document: importDocument })}
                      pickedSurfaceSource={pickedSurfaceSource}
                      onOpenSurfaceMask={id => {
                        if (desktop) changeDesktopWorkspace('texture')
                        else handlePause()
                        setTextureWorkspace({ surfaceMask: { id, timeMs: currentTimeMs }, document: editor.getDocumentSignal() })
                      }}
                      pivotPicking={pivotPicking}
                      onPickMotionPath={layerId => setPathPickMode(current =>
                        current?.targetLayerId === layerId ? null : { targetLayerId: layerId })}
                      pickingMotionPath={pathPickMode?.targetLayerId === selectedLayerId}
                      onAssignMotionPath={assignMotionPathToLayer}
                      ikDiagnostics={frame.ikDiagnostics}
                      expressionFrame={frame}
                      expressionExternalTime={expressionAuthoringClock}
                      getScene={editor.getScene}
                      isTransactionActive={editor.isTransactionActive}
                      layer={selectedLayer}
                      currentTimeMs={currentTimeMs}
                      selectedTimelineId={selectedTlId}
                      onNormalizeAudio={normalizeAudio}
                      composition={scene.composition}
                      onLayerChange={updateLayer}
                      onCompositionChange={updateComposition}
                      imageActions={desktop ? imageActions : undefined}
                      onImportPaintImage={(file, layerId) => { void importPaintImage(file, layerId) }}
                      parameters={scene.parameters}
                      allLayers={scene.layers}
                      allTimelines={scene.timelines.map(t => ({ id: t.id, durationMs: t.durationMs }))}
                      // BL-24 fix: PropertiesPanel'den Convert to Spline butonu kaldırıldı.
                      // Shape'ler parametrik kalır; properties'te geometry params görünür.
                      onConvertToSpline={undefined}
                      scene={scene}
                      parameterWires={scene.parameterWires}
                      onRequestNewWire={wireModal.openForTarget}
                      onEditWire={wireModal.openForEdit}
                      dispatchCommand={dispatchCommand}
                    />
                    {selectedKfIds.size > 0 && (
                      <KeyframeInspector
                        scene={scene}
                        selectedTimelineId={selectedTlId}
                        selectedKfIds={selectedKfIds}
                        editor={editor}
                      />
                    )}
                  </div>
                ),
              },
              { id: 'geometryEdit', title: 'Edit', render: () => renderGeometryPanel(desktop ? 'tools' : undefined) },
              { id: 'geometryModifiers', title: 'Modifiers', render: () => renderGeometryPanel('modifiers') },
              { id: 'layerEffects', title: 'Effects', render: () => <LayerEffectsPanel layer={selectedLayer} onAdd={addLayerEffect} /> },
              {
                id: 'viewportHelpers', title: 'Viewport Helpers',
                render: () => <div ref={setViewportHelpersHost} className="min-h-0 flex-1 overflow-y-auto" />,
              },
              {
                id: 'motionKeys', title: 'Motion Keys',
                render: () => <MotionKeysPanel active={motionKeyEditing} layerName={selectedLayer?.name} controlsRef={setMotionControlsHost} />,
              },
              {
                id: 'timeline', title: 'Timeline',
                render: () => (
                  <div className="h-full bg-gray-900 overflow-hidden" data-panel="timeline">
                    <TimelinePanel layerScope={layerIsolation.contentScope}
                      layerEditing={desktop ? timelineLayerEditing : undefined}
                      scene={scene}
                      authoring={timelineAuthoring}
                      revealRequest={timelineReveal}
                      editor={editor}
                      settings={timelineSettings}
                      onSettingsChange={setTimelineSettings}
                      selectedLayerId={selectedLayerId}
                      selectedLayerIds={selectedLayerIds}
                      selectedTimelineId={selectedTlId}
                      selectedKfIds={selectedKfIds}
                      currentTimeMs={timelineAuthoring.localTimeMs}
                      isPlaying={isPlaying}
                      playbackSpeed={playbackSpeed}
                      onTimeChange={seekAuthoring}
                      onPlayToggle={handlePlayToggle}
                      onSelectTimeline={id => { setMCPTimelineIds(null); selectTimeline(id) }}
                      onSelectKeyframes={setSelectedKfIds}
                      onSelectLayer={selectLayer}
                      onToggleLayerFlag={toggleLayerFlag}
                      onPlaybackSpeedChange={setPlaybackSpeed}
                      onPlaySegment={(tlId, segId, loop) => runtime.playSegment(tlId, segId, loop)}
                      activeSegmentId={runtime.segmentState?.segmentId ?? null}
                      ghostSettings={ghostSettings}
                      onGhostUpdate={updateGhostSettings}
                      onGhostToggle={toggleGhost}
                      onGhostPreset={applyGhostPreset}
                      onEditWire={wireModal.openForEdit}
                      onWireRequest={wireModal.openForTarget}
                      revealProperty={revealProperty}
                      audioControls={<AudioOutputControls scene={scene} timelineId={selectedTlId}
                        documentSignal={importDocument}
                        getState={audioTransport.getState} subscribeMeter={audioTransport.subscribeMeter}
                        onMasterChange={volume => updateComposition({ ...scene.composition, audioVolume: volume })}
                        onMasterMute={muted => updateComposition({ ...scene.composition, audioMuted: muted })} />}
                    />
                  </div>
                ),
              },
              {
                id: 'curveEditor', title: 'Curve Editor',
                render: () => (
                  <div className="h-full min-h-0 overflow-hidden" data-panel="curveEditor">
                  <CurveEditor layerScope={layerIsolation.contentScope}
                    scene={scene}
                    collisionPolicy={timelineAuthoring.collisionPolicy}
                    onCollisionPolicyChange={timelineAuthoring.setCollisionPolicy}
                    editor={editor}
                    selectedLayerId={selectedLayerId}
                    selectedLayerIds={selectedLayerIds}
                    selectedTimelineId={selectedTlId}
                    currentTimeMs={timelineAuthoring.localTimeMs}
                    onTimeChange={seekAuthoring}
                    selectedKfIds={selectedKfIds}
                    onSelectKeyframes={setSelectedKfIds}
                  />
                  </div>
                ),
              },
              {
                id: 'dopeSheet', title: 'Dope Sheet',
                render: () => (
                  <div className="h-full min-h-0 overflow-hidden" data-panel="dopeSheet">
                  <DopeSheetPanel layerScope={layerIsolation.contentScope}
                    scene={scene}
                    collisionPolicy={timelineAuthoring.collisionPolicy}
                    onCollisionPolicyChange={timelineAuthoring.setCollisionPolicy}
                    editor={editor}
                    settings={timelineSettings}
                    onSettingsChange={setTimelineSettings}
                    selectedLayerId={selectedLayerId}
                    selectedLayerIds={selectedLayerIds}
                    selectedTimelineId={selectedTlId}
                    selectedKfIds={selectedKfIds}
                    currentTimeMs={timelineAuthoring.localTimeMs}
                    isPlaying={isPlaying}
                    onTimeChange={seekAuthoring}
                    onSelectKeyframes={setSelectedKfIds}
                    onSelectLayer={selectLayer}
                  />
                  </div>
                ),
              },
              {
                id: 'curveModifiers', title: 'Animation Modifiers',
                render: () => (
                  <CurveModifierStackPanel
                    scene={scene}
                    selectedTimelineId={selectedTlId}
                    selectedKfIds={selectedKfIds}
                    editor={editor}
                  />
                ),
              },
              {
                id: 'parameters', title: 'Parameters',
                render: () => <ParametersPanel scene={scene} editor={editor} />,
              },
              {
                id: 'events', title: 'Events',
                render: () => <EventsPanel scene={scene} editor={editor} />,
              },
              {
                id: 'motionBinding', title: 'Bindings',
                render: () => <MotionBindingPanel scene={scene} editor={editor} />,
              },
              {
                id: 'wiring', title: 'Wires',
                render: () => (
                  <WiringListPanel
                    scene={scene}
                    editor={editor}
                    wireErrors={frame.wireErrors}
                    onEditWire={wireModal.openForEdit}
                    onCreateWire={wireModal.openNew}
                  />
                ),
              },
              {
                id: 'selection', title: 'Select',
                render: () => (
                  <SelectionPanel
                    scene={scene}
                    selectedLayerId={selectedLayerId}
                    onSelectMatched={(ids) => {
                      replaceLayerSelection(ids, null)
                    }}
                  />
                ),
              },
              {
                id: 'runtimePreview', title: 'Preview',
                render: () => <RuntimePreviewPanel scene={scene} runtime={runtime} />,
              },
              {
                id: 'player', title: 'Player',
                render: () => <ChronoPlayerPanel scene={scene} assets={assetCache} />,
              },
              {
                id: 'assets', title: 'Assets',
                render: () => (
                  <AssetsPanel
                    desktop={desktop}
                    onBrowseProject={desktop ? revealProjectTree : undefined}
                    scene={scene}
                    editor={editor}
                    selectedTimelineId={selectedTlId}
                    currentTimeMs={currentTimeMs}
                    onSelectLayer={(id) => selectLayer(id)}
                    onImportFiles={handleImportFiles}
                    onEditTexture={openProjectTexture}
                  />
                ),
              },
              {
                id: 'particles', title: 'Particle',
                render: () => (
                  <ParticlePanel
                    scene={scene}
                    selectedLayer={selectedLayer}
                    onLayerChange={updateLayer}
                    onSelectLayer={selectLayer}
                    session={particleSimulation.session}
                    bake={particleBake}
                    timeMs={currentTimeMs}
                    onSeek={handleSeek}
                    onPause={handlePause}
                  />
                ),
              },
              {
                id: 'physicsSimulations', title: 'Physics',
                render: () => (
                  <PhysicsSimulationsPanel
                    scene={scene}
                    selectedLayerId={selectedLayerId}
                    selectedTimelineId={selectedTlId}
                    currentTimeMs={currentTimeMs}
                    controller={physicsBake}
                    onOpenParticles={() => dock.dispatchRestorePanel('particles')}
                    viewportOverlay={physicsViewportOverlay}
                    onViewportOverlayChange={setPhysicsViewportOverlay}
                  />
                ),
              },
              {
                id: 'jobsBake', title: 'Jobs & Bake',
                render: () => <JobsBakePanel controller={physicsBake} editor={editor} particleBake={particleBake} surfaceMask={surfaceMask} />,
              },
              {
                // BL-76 — Authoring Script REPL (JS host + scene API facade).
                id: 'scriptConsole', title: 'Script',
                render: () => (
                  <ScriptConsolePanel
                    getScene={() => scene}
                    dispatchCommand={dispatchCommand}
                  />
                ),
              },
              {
                id: 'resourceMonitor', title: 'Resources & Performance',
                render: () => <ResourceMonitorPanel scene={scene} assets={assetCache} audio={audioTransport} isPlaying={isPlaying} />,
              },
            ] satisfies PanelDefinition[])
            // Fullscreen canvas: skip the dock entirely and render only the
            // canvas panel as a full-bleed surface. Esc (handled in the
            // useEffect above) restores the normal dock layout.
            if (fullscreenCanvas) {
              const canvasDef = registry.get('canvas')
              return (
                // `fixed inset-0` so the canvas covers the ENTIRE viewport,
                // not just the dock work area — the page header / toolbar
                // is hidden underneath while fullscreen is active.
                <div data-fullscreen-canvas className="fixed inset-0 z-[100] bg-gray-800">
                  {canvasDef?.render()}
                  <button
                    onClick={() => setFullscreenCanvas(false)}
                    title="Exit fullscreen (Esc)"
                    className="absolute top-3 left-3 z-[110] px-2.5 py-1 text-xs font-mono
                               bg-gray-900/90 border border-gray-700 text-gray-300
                               hover:bg-gray-800 rounded"
                  >
                    ⛶ Exit fullscreen <span className="text-gray-500 ml-1">Esc</span>
                  </button>
                </div>
              )
            }
            return <>
              <DockLayout node={visibleDock} registry={registry} onTabSelect={dock.dispatchTab}
                onClosePanel={dock.dispatchClosePanel} onResize={dock.dispatchResize} onCollapse={dock.dispatchCollapse} />
              {desktop && Object.entries(floatingPanels).map(([id, point]) => {
                const definition = registry.get(id)
                if (!definition || panelWindows.openWindows.some(panel => panel.id === id)) return null
                return <WorkbenchWindow key={id} id={'dock-' + id} title={definition.title} label={definition.title}
                  panel icon={definition.title.slice(0, 2)} startAt={point ?? undefined}
                  onClose={() => { dismissFloating(id); dock.dispatchClosePanel(id) }}
                  onDock={edge => { dismissFloating(id); dock.dispatchDrop(id, ROOT_LEAF_ID, edge) }}>
                  {definition.render()}
                </WorkbenchWindow>
              })}
              {desktop && <DockPanelWindowPortals panels={panelWindows} registry={registry} onDock={dock.dispatchRestorePanel} />}
            </>
          })()}
          </div>
          {desktop && (editing2d && showViewportGallery || desktopMode === '3d') && !detail.session &&
            <DesktopViewportWorkspace gallery={editing2d ? graphicsGallery : modelingGallery}
              graphicsLayout={graphicsViewportLayout} onGraphicsLayoutChange={setGraphicsViewportLayout}
              projectTree={showModelProjectTree ? renderDesktopProjectTree(() => setShowModelProjectTree(false)) : undefined}
              onNewProject={() => showProjectCenter()}
              modelTools={editing2d ? undefined : {
                boxedModels: scene.layers.filter(layer => layer.type === 'model3d'), importing: importActiveCount > 0,
                onImport: importDesktopModel, onOpenBoxed: openItemDetail,
              }} />}
          {desktopMode === 'texture' && <TextureWorkspace key={activeTexture?.surfaceMask?.id ?? activeTexture?.layerTarget?.id ?? activeTexture?.asset?.id ?? 'texture'} editor={editor} embedded onEditingChange={setTextureEditing}
            sharedImageIds={sharedSpriteTextures}
            initialAsset={activeTexture?.asset} layerTarget={activeTexture?.layerTarget} surfaceMask={activeTexture?.surfaceMask} meshTexture={activeTexture?.meshTexture} onClose={() => changeDesktopWorkspace('graphics')}
            onDocumentClose={() => activeTexture?.layerTarget ? changeDesktopWorkspace('graphics', false, true) : setTextureWorkspace(null)} />}
          {(desktopMode === 'game' || desktopMode === '2d' && gamePreviewActive) && <div
            className={desktopMode === 'game' ? 'contents' : 'hidden'}><DesktopGameWorkspace
            key={sessionIdentity.id} documentId={sessionIdentity.id} dock={gameDock} source={gameWorkspace?.present ?? undefined}
            activeGameId={gameWorkspace?.activeGameId} activeLevelId={gameWorkspace?.activeLevelId}
            editorStartupLevels={gameWorkspace?.editorStartupLevels}
            onSelectLevel={editor.selectGameLevel}
            onEdit={editGameSource}
            onUndo={undoGame} onRedo={redoGame}
            canUndo={!!gameWorkspace?.past.length} canRedo={!!gameWorkspace?.future.length}
            compositions={gameCompositions} onOpenComposition={scenes2D.open} onOpenEmitterSource={openGameEmitterSource}
            onOpenAnimationSource={openGameAnimationSource}
            onEditAnimationSource={editGameAnimationSource}
            onCreateAnimationSource={createGameLibraryAnimation}
            library={{ scene: editor.committedScene, project: projects, previews: previews.images,
              onOpenComposition: scenes2D.open, onOpenModel: openDesktopProjectScene, onEditGameModel: editGameModel,
              onOpenMotionLayer: openGameMotionLayer,
              onOpenImage: openProjectTexture, onImportImage: projectSceneCommandsBlocked ? undefined : pickGameLibraryImage,
              onReimport: pickGameLibraryReimport, reimportBusy: projectSceneCommandsBlocked,
              onImportComposition: (folder, onAdded) => pickGameCompositionFile({ folder, onAdded }),
              onReimportComposition: id => pickGameCompositionFile({ id }),
              onNewComposition: scenes2D.canCreate && !projectSceneCommandsBlocked
                ? folder => scenes2D.create(id => placeGameLibrarySource('composition', id, folder)) : undefined,
              onNewModel: createDesktopModel, onSave: saveFolderProject }}
            timelineSources={gameCompositionSources}
            visualSources={gameVisualSources}
            buildOutput={gameBuildOutput?.document === importDocument ? gameBuildOutput : undefined}
            onSaveGameSettings={saveFolderProject}
            onPreviewActiveChange={setGamePreviewActive}
            onExport={exportGame}
            renderVisual={(id, timeMs, sample, pinnedSource, sourceLayerId) => {
              const source = pinnedSource ?? gameVisualSources.get(id)
              return source ? <GameCompositionView scene={source} timeMs={timeMs} sample={sample} sourceLayerId={sourceLayerId} /> : null
            }} /></div>}
          {desktop && showProjectDrawer && <div className="desktop-project-drawer desktop-surface">
            {renderDesktopProjectTree(() => setShowProjectDrawer(false))}
          </div>}
          {desktop && <DesktopHelperDocs open={showHelperDocs} onClose={() => setShowHelperDocs(false)} />}
          {detail.session && <ItemDetailWorkspace key={detail.session.id} session={detail.session} editor={editor}
            timeMs={detailTimeMs} onClose={detail.close} desktop={desktop} projectKey={projects.project?.key}
            initialModelSelection={activeGameModelEdit?.part && (activeGameModelEdit.part.kind === 'instance'
              ? { instanceId: activeGameModelEdit.part.id }
              : { instanceId: activeGameModelEdit.part.kind === 'primitive' ? PRIMITIVE_SELECTION_INSTANCE : SHAPE_SELECTION_INSTANCE,
                nodeId: activeGameModelEdit.part.id })}
            onApplied={desktop && detail.session.projectModel
              ? image => previews.remember('3d', detail.session!.layer.id, image) : undefined} />}
        </div>
        </DesktopViewportToolDock>
        </GradientPreviewProvider>
      </DockDragProvider>

      {!desktop && activeTexture && <TextureWorkspace editor={editor} initialAsset={activeTexture.asset} surfaceMask={activeTexture.surfaceMask} layerTarget={activeTexture.layerTarget} meshTexture={activeTexture.meshTexture}
        onClose={() => setTextureWorkspace(null)} onApplied={id => { if (id) selectLayer(id) }} />}

      {linkedMediaDeletion && <LayerMediaDeletionDialog removable={linkedMediaDeletion.removable} retained={linkedMediaDeletion.retained}
        onCancel={cancelLinkedMediaDeletion} onConfirm={resolveLinkedMediaDeletion} />}

      {desktop && scenes2D.dialog && <ProjectSceneNameDialog kind="2D"
        initialName={scenes2D.dialog.name} rename={!!scenes2D.dialog.id} onSubmit={scenes2D.submitName}
        onClose={scenes2D.closeDialog} />}
      {desktop && sceneNameDialog && !sceneNameDialog.document.aborted && <ProjectSceneNameDialog
        initialName={sceneNameDialog.name} rename={!!sceneNameDialog.id} onSubmit={submitDesktopModelName}
        onClose={() => setSceneNameDialog(undefined)} />}

      {/* ── JSON Modal ─────────────────────────────────────────────── */}
      {displayAvailable && welcome.isOpen && (desktop
        ? <DesktopProjectCenter key={String(saveProjectCopy)} projects={projects} copy={saveProjectCopy}
            onClose={welcome.close} onImport={openSceneJson} legacyError={welcome.error}
            initialKind={desktopMode === '3d' ? '3d' : '2d'} graphics={graphicsGallery} modeling={modelingGallery}
            onBrowseActive={kind => {
              changeDesktopWorkspace(kind === '3d' ? '3d' : 'graphics')
              if (kind === '2d') showGraphicsGallery()
              welcome.close()
            }} />
        : <WelcomeScreen composition={scene.composition} layerCount={scene.layers.length}
            showOnStartup={welcome.showOnStartup} onStartupChange={welcome.changeStartup}
            error={welcome.error} onCreate={newScene} onOpenProject={openSceneJson} onContinue={welcome.close} />)}
      {desktop && projects.renameTarget && <ProjectSceneNameDialog kind="project" rename
        initialName={projects.renameTarget.name} onClose={projects.closeRename} onSubmit={projects.rename} />}
      {releaseNotes.isOpen && !welcome.isOpen && <ReleaseNotesDialog onClose={releaseNotes.close} />}

      {showJson && <JsonModal scene={scene} onSaveProject={saveSceneJson} documentSignal={importDocument} onClose={() => setShowJson(false)} />}

      {/* ── Composition Preset Modal ───────────────────────────────── */}
      {showCompModal && (
        <CompositionPresetModal
          assets={scene.assets}
          composition={scene.composition}
          timelineId={selectedTlId || null}
          onApply={updateComposition}
          onClose={() => setShowCompModal(false)}
        />
      )}

      {/* ── Shortcut Help Modal ────────────────────────────────────── */}
      {desktop && showDesktopSettings && <DesktopSettings snap={snap} motionPath={desktopMotionPath}
        setMotionPath={updateDesktopMotionPath} quickAppearance={quickAppearance} setQuickAppearance={updateQuickAppearance}
        projects={projects} resetLayout={dock.resetLayout}
        animationLayout={() => dock.applyLayoutPreset(defaultLayout({ assetsOnLeft: true, preset: 'animation' }))}
        onClose={() => setShowDesktopSettings(false)} />}
      {showHelp && <ShortcutHelpModal initialMode={detail.session?.animation ? '3d' : '2d'} onClose={() => setShowHelp(false)} />}

      {/* ── BL-80 Raster image export (PNG / WEBP / JPEG) ─────────────── */}
      {showRasterExport && (
        <RasterExportDialog
          scene={scene}
          documentSignal={importDocument}
          assets={assetCache}
          timeMs={currentTimeMs}
          onClose={() => setShowRasterExport(false)}
          onExported={(filename, warnings) => {
            if (warnings.length > 0) {
              toast.success(`Exported ${filename}`, { detail: warnings.join(' ') })
            } else {
              toast.success(`Exported ${filename}`)
            }
          }}
          onError={(message) => toast.error('Image export failed', { detail: message })}
        />
      )}

      {/* ── BL-84 SVG (vector) export ─────────────────────────────────── */}
      {showSvgExport && (
        <SVGExportDialog
          scene={scene}
          documentSignal={importDocument}
          timeMs={currentTimeMs}
          onClose={() => setShowSvgExport(false)}
          onExported={(filename, warnings) => {
            if (warnings.length > 0) {
              toast.success(`Exported ${filename}`, { detail: warnings.join(' ') })
            } else {
              toast.success(`Exported ${filename}`)
            }
          }}
          onError={(message) => toast.error('SVG export failed', { detail: message })}
        />
      )}

      {/* ── BL-83 Image sequence export (ZIP) ─────────────────────────── */}
      {showSequenceExport && (
        <SequenceExportDialog
          scene={scene}
          documentSignal={importDocument}
          assets={assetCache}
          onClose={() => setShowSequenceExport(false)}
          onExported={(filename, frameCount, warnings) => {
            const base = `Exported ${filename} (${frameCount} frames)`
            if (warnings.length > 0) toast.success(base, { detail: warnings.join(' ') })
            else toast.success(base)
          }}
          onError={(message) => toast.error('Sequence export failed', { detail: message })}
        />
      )}

      {lottieExportFormat&&<LottieExportDialog scene={editor.committedScene} format={lottieExportFormat} selectedTimelineId={selectedTlId}
        documentSignal={importDocument} onClose={()=>setLottieExportFormat(null)}
        onExported={filename=>toast.success(`Exported ${filename}`)} />}

      {showRenderSettings && (
        <RenderSettingsDialog
          scene={scene}
          assets={assetCache}
          currentTimeMs={currentTimeMs}
          selectedTimelineId={selectedTlId}
          documentSignal={importDocument}
          onClose={() => setShowRenderSettings(false)}
          onCompleted={(completion, warnings) => {
            const message = completion.filename ? `Rendered ${completion.filename} (${completion.frameCount} frames)` : completion.backend === 'chorono'
              ? `Opened ${completion.intent === 'still' ? 'current frame' : `${completion.frameCount}-frame video source`} in Chorono Render`
              : `Rendered ${completion.filename ?? (completion.artifact === 'png' ? 'PNG' : 'PNG sequence')} with the built-in renderer`
            toast.success(message, warnings.length ? { detail: warnings.join(' ') } : undefined)
          }}
          onError={(message) => toast.error('Render failed', { detail: message })}
        />
      )}

      {/* ── Import from URL (BL-09) ──────────────────────────────────── */}
      {importUrlDocument === importDocument && !importDocument.aborted && (
        <ImportUrlModal
          onImport={(url) => { if (!importUrlDocument?.aborted && importUrlDocument === editor.getDocumentSignal()) void importAnyUrl(url) }}
          onClose={() => setImportUrlDocument(null)}
        />
      )}

      {/* ── Import preflight preview (BL-09) ──────────────────────────── */}
      {pendingImport && pendingImport.document === importDocument && !importDocument.aborted && (
        <ImportPreviewModal
          fileName={pendingImport.file.name}
          preflight={pendingImport.preflight}
          onConfirm={animationId => {
            if (!pendingImport.document.aborted && pendingImport.document === editor.getDocumentSignal())
              void importAnyFile(pendingImport.file, { dotLottieAnimationId: animationId })
            setPendingImport(null)
          }}
          onCancel={() => setPendingImport(null)}
        />
      )}

      {/* ── Sprite sheet grid import (BL-07b) ─────────────────────────── */}
      {pendingSprite && pendingSprite.document === importDocument && !importDocument.aborted && (
        <SpriteSheetImportModal
          file={pendingSprite.file}
          onImport={(opts) => { if (!pendingSprite.document.aborted && pendingSprite.document === editor.getDocumentSignal()) void importSpriteSheet(pendingSprite.file, opts) }}
          onClose={() => setPendingSprite(null)}
        />
      )}

      {/* ── BL-59 Clone Modal ──────────────────────────────────────── */}
      {cloneModalSource && (
        <CloneModal
          source={cloneModalSource}
          sourceCount={cloneModalIds.length}
          hasAnimationOnSource={cloneModalIds.some(id => { const layer = scene.layers.find(item => item.id === id); return layer ? sourceHasAnimation(layer, true) : false })}
          onApply={handleCloneApply}
          onClose={() => { setCloneModalSource(null); setCloneModalIds([]); setCloneModalScene(null) }}
        />
      )}

      {/* Array controls and viewport share one pinned source/solution. */}
      {arrayAuthoring.active && (arrayAuthoring.mirror ? <MirrorWindow authoring={arrayAuthoring} /> : <ArrayModal authoring={arrayAuthoring} />)}

      {/* ── BL-05: Wire Parameter modal (formula-driven parameter wiring) ── */}
      {wireModal.isOpen && (
        <WireParameterModal
          scene={scene}
          editor={editor}
          sourceOverrides={frame.wireSourceOverrides} paramValues={frame.paramValues}
          existingWire={wireModal.editWire}
          preFilledTarget={wireModal.newTarget}
          onClose={wireModal.close}
        />
      )}

      {/* ── Toast notifications (lives above everything) ───────────── */}
      {pendingAgentHandoff && <AgentHandoffDialog
        key={`${pendingAgentHandoff.context.sessionId}:${pendingAgentHandoff.intent}:${pendingAgentHandoff.context.timeMs}`}
        intent={pendingAgentHandoff.intent}
        context={pendingAgentHandoff.context}
        onCopy={detail => copyAgentHandoff(pendingAgentHandoff.context, pendingAgentHandoff.intent, detail)}
        onClose={() => setPendingAgentHandoff(null)}
      />}
      <ToastContainer />
    </div>
  )
}

/** Creates the same portable starter file for the toolbar and 3D workspace. */
function createEmptyModelFile(name = 'Empty 3D Scene'): File {
  return new File([JSON.stringify(emptyModelSceneDocument())], `${name}.gltf`, { type: 'model/gltf+json' })
}

// ── Helper: dotted-path numeric reader for Layer property comparison ───────
// Used by the auto-key pipeline to detect which animatable fields actually
// changed between two Layer snapshots so we only emit keyframes for those.
function readNumber(obj: unknown, path: string): number | undefined {
  const parts = path.split('.')
  let cur: unknown = obj
  for (const p of parts) {
    if (cur && typeof cur === 'object' && p in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[p]
    } else { return undefined }
  }
  return typeof cur === 'number' ? cur : undefined
}
