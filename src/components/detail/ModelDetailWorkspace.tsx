'use client'
import { modelLimits } from '@/lib/resources/modelLimits'
import { useFaceExtrude } from './model3d/useFaceExtrude'
import { meshTransferReason } from '@/lib/model3d/modeling/object-tools/transferMeshElements'
import { usePolyEditTools } from './model3d/usePolyEditTools'
import { MeshSoftSelectionControls } from '@/components/editorGeometry/MeshSoftSelectionControls'
import { defaultPolySoftSelection } from '@/lib/model3d/modeling/poly/polySoftSelection'
import { usePolyStackEditor } from './model3d/usePolyStackEditor'
import {ModelImportedWeights} from './model3d/rig/ModelImportedWeights'
import {editImportedWeights,type WeightEdit} from '@/lib/model3d/modeling/organic/importedWeights'
import { ModelClonePanel } from './model3d/ModelClonePanel'
import { defaultCopySteps, copyCapacity, type CopySteps } from '@/lib/model3d/modeling/object-tools/repeatCopies'
import { makeRepeatCopiesCommand } from '@/lib/editor/geometryAuthoring/Model3DObjectCopyActions'
import { makeModelObjectMirrorCommand } from '@/lib/editor/geometryAuthoring/Model3DObjectMirrorCommand'
import type { ModelObjectMirrorSettings } from '@/lib/model3d/modeling/object-tools/modelObjectMirror'
import { makeModelObjectArrayCommand } from '@/lib/editor/geometryAuthoring/Model3DObjectArrayActions'
import { ModelModifierStackPanel, type UvModifierGizmo } from './model3d/ModelModifierStackPanel'
import { ModelImportedUvMapPanel } from './model3d/ModelImportedUvMapPanel'
import type { UvGizmoControls } from './model3d/uv/ModelUvGizmoOverlay'
import { modelPlacementMatrix, modelScenePlacementMatrix } from '@/lib/model3d/modeling/object-tools/modelPlacementMatrix'
import { evaluatePolyObject, objectMeshSnapshot } from '@/lib/model3d/modeling/poly/editableMesh'
import { primitiveMeshSnapshot } from '@/lib/model3d/modeling/poly/meshSnapshot'
import { convertPrimitiveToEditable } from '@/lib/model3d/modeling/poly/convertEditableMesh'
import { useModelSimulation } from './model3d/simulation/useModelSimulation'
import { ModelSimulationPanel } from './model3d/simulation/ModelSimulationPanel'
import { ModelSimulationTransport } from './model3d/simulation/ModelSimulationTransport'
import { MODEL_SIMULATION_DYNAMICS_VISIBLE, MODEL_SIMULATION_TASKS, ModelSimulationTasks, type ModelSimulationTask } from './model3d/simulation/ModelSimulationTasks'
import { useModelParticleBake } from './model3d/simulation/useModelParticleBake'
import { ModelParticleBakePanel } from './model3d/simulation/ModelParticleBakePanel'
import { prepareModelParticleRenderCapture } from '@/lib/model3d/render/modelParticleRenderCapture'
import { modelBoxSourceHash } from '@/lib/model3d/render/modelBoxOutput'
import { captureModelRenderGlb } from '@/lib/model3d/render/captureModelRenderGlb'
import { assetSourcePool } from '@/lib/asset/sources'
import { defaultNativeWeightBrush } from '@/lib/model3d/modeling/organic/nativeWeightBrush'
import type { ModelWeightPaint } from './model3d/rig/useModelWeightPaint'
import { applySpeechNotes } from '@/lib/editor/detail/speechPoseCommand'
import type { FaceKey } from '@/lib/model3d/face/helpers/source'
import { canOffsetModelJoint, maskedFacePose, captureModelCharacterPose, type SavedModelCharacterPose } from '@/lib/model3d/animation/modelCharacterPose'
import { applyModelPoseAtTime, clearModelJointOffset, editModelPoseDriver, editModelPoseInstance } from '@/lib/editor/detail/modelCharacterPoseCommand'
import { modelFaceValuePath, boundModelFaceChannels, modelPoseDriverControlPath } from '@/lib/model3d/animation/modelCharacterPath'
import { IDENTITY_QUATERNION, multiplyUnitRotations, xyzDegreeRotation } from '@/lib/geometry/UnitQuaternion'
import type { ModelPoseDriver } from '@/lib/model3d/rig/modelPoseDriver'
import type { ModelRigProjection } from '@/lib/model3d/inspection/types'
import { modelWireTargetPaths } from '@/lib/model3d/wiring/modelWireSource'
import { projectCharacterScene } from '@/lib/model3d/character/characterSource'
import { ModelCharacterPackagePanel } from './model3d/rig/ModelCharacterPackagePanel'
import { ModelCharacterPoseControls } from './model3d/rig/ModelCharacterPoseControls'
import { ModelPoseDriverControls } from './model3d/rig/ModelPoseDriverControls'
import { hasFaceBinding, modelFaceJointIds, withModelFace, type ModelFaceSettings } from '@/lib/model3d/face/modelFaceSource'
import { ModelNativeRigWorkspace } from './model3d/rig/ModelNativeRigWorkspace'
import { useModelCommandPreview } from './model3d/useModelCommandPreview'
import { nativeBoneNodes, nativeSkinRecord, resolveNativeBone } from '@/lib/model3d/modeling/organic/nativeRigState'
import { nativeSkinInputMesh, previewNativeSkinTransforms, withNativeSkin } from '@/lib/model3d/modeling/organic/nativeSkinCommands'
import { removeNativeSkinBoneBranch } from '@/lib/model3d/modeling/organic/removeNativeSkinBoneBranch'
import { zeroBoneTransform, type NativeSkinSource } from '@/lib/model3d/modeling/organic/nativeSkinSource'
import { useNativeLoopChain } from './model3d/rig/useNativeLoopChain'
import { useModelBoneAuthoring } from './model3d/rig/useModelBoneAuthoring'
import { ModelManualSkeletonTools } from './model3d/rig/ModelManualSkeletonTools'
import { useNativeSkinTestPose } from './model3d/rig/useNativeSkinTestPose'
import { useRigViewportTargets } from './model3d/rig/useRigViewportTargets'
import { ModelViewportSelectionPrompt } from './model3d/ModelViewportSelectionPrompt'
import { useImportedLoopSkin } from './model3d/rig/useImportedLoopSkin'
import { ModelLoopChainControls } from './model3d/rig/ModelLoopChainControls'
import { ModelNativeFkHelpers } from './model3d/rig/ModelNativeFkHelpers'
import { importedLoopChain } from '@/lib/model3d/modeling/organic/importedLoopChain'
import { IMPORTED_RIG_VERTEX_LIMIT, IMPORTED_RIG_TRIANGLE_LIMIT, IMPORTED_LOOP_PLANAR_DEVIATION, previewImportedSkinTransforms } from '@/lib/model3d/modeling/organic/importedSkinSource'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import type { ModelTextureSurfaceTarget, ModelUvFaceTarget, ModelUvTexturePreview, ModelSelection, ModelViewCamera, ModelWorldMeasurement } from '@/lib/model3d/inspection/types'
import type { ModelRenderTarget } from '@/lib/model3d/render/modelRenderTarget'
import type { Model3DData } from '@/lib/model3d/types'
import { ModelTextureReprojectionControls, ModelTextureReprojectionPreview, type TextureReprojectionView } from './model3d/texture/ModelTextureReprojection'
import { readReprojectionSource } from '@/lib/model3d/texture/reproject/readReprojectionSource'
import type { TextureReprojectionRecord } from '@/lib/model3d/texture/reproject/reprojectionRecords'
import { editorAnalytics } from '@/lib/editor/analytics'
import { useLayerSelectionState } from '@/lib/selection/useLayerSelectionState'
import { IMAGE_DOCUMENT_LIMITS, imageId, newImageDocument, type ImageDocumentSnapshot } from '@/lib/asset/imageDocument'
import type { Asset } from '@/lib/asset/types'
import type { ChronoScene } from '@/lib/types'
import { uvTextureTileGuide, type ModelUvTextureLink } from '@/lib/model3d/uv/uvTextureAssets'
import { imageDocumentFromAsset, makeApplyImageDocumentCmd } from '@/lib/asset/imageDocument/sceneAdapter'
import { modelClipCommand } from '@/lib/editor/detail'
import { ModelTextureDocumentEditor, textureDocumentUvGuide } from './model3d/texture/ModelTextureDocumentEditor'
import { ModelLinkedTextureEditor } from './model3d/texture/ModelLinkedTextureEditor'
import { ModelUvLinkedTextures, type UvTextureDestination } from './model3d/uv/ModelUvLinkedTextures'
import { retainDraftTextureAssets } from '@/lib/model3d/texture/modelTextureDocument'
import { assignModelUvTexture } from '@/lib/model3d/texture/assignModelUvTexture'
import { assignModelBaseColor } from '@/lib/model3d/texture/assignModelBaseColor'
import { linkModelBaseColorImage, linkModelTextureInput } from '@/lib/model3d/material/modelBaseColorGraph'
import { ModelMaterialBaseColor } from './model3d/texture/ModelMaterialBaseColor'
import { createMeshBakeAsset } from '@/lib/model3d/texture/bake/createMeshBakeAsset'
import { MESH_BAKE_FIELDS, MESH_BAKE_PORTS, type MeshBakePort, type MeshBakeRecordBase } from '@/lib/model3d/texture/bake/meshBakeRecords'
import { modelBakeSources } from '@/lib/model3d/inspection/modelBakeSources'
import { MODEL_INSTANCE_NODE_ID, modelSelectionFromKey, modelSelectionKey, rigViewportSelections, selectableModelObjects } from '@/lib/model3d/inspection/modelSelection'
import { combineLayerSelection, createLayerSelection, retainLayerSelection } from '@/lib/selection/layerSelection'
import type { SelectionMode } from '@/lib/selection/selectionGesture'
import { contentInstance, modelAssetIds, withModelContent } from '@/lib/model3d/content/modelContent'
import { modelResourceLookup } from '@/lib/model3d/inspection/modelResourceLookup'
import { bindModelTextureStack, modelExplicitBaseColorReady, modelTextureStackHasOutput } from '@/lib/model3d/texture/modelTextureStackBinding'
import { planTexturePolygonFill, type TexturePolygonFillMode } from '@/lib/model3d/texture/texturePolygonFill'
import { usesTextureFaceIds, type TextureFaceHit, type TextureFaceIdDomain } from '@/lib/model3d/texture/textureFaceIds'
import { ModelViewport, type ModelDuplicationRequest } from './model3d/ModelViewport'
import { ModelViewportLayout } from './model3d/ModelViewportLayout'
import { useModelViewportLayoutState } from './model3d/useModelViewportLayoutState'
import { ModelSnapPanel } from './model3d/ModelSnapControls'
import { resolveModelViewportDefaults, type ModelViewportPreferences } from './model3d/modelViewportPreferences'
import { ModelSceneExplorer } from './model3d/ModelSceneExplorer'
import { ModelNodeInspector } from './model3d/ModelNodeInspector'
import { ModelSceneControls } from './model3d/ModelSceneControls'
import { ModelPrimitiveInspector } from './model3d/ModelPrimitiveInspector'
import { SHAPE_SELECTION_INSTANCE } from '@/lib/model3d/modeling/creation/nativeShapeSource'
import { ModelShapeInspector } from './model3d/creation/ModelShapeInspector'
import { MAX_PRIMITIVE_OBJECTS, PRIMITIVE_SELECTION_INSTANCE, updatePrimitive, type PrimitiveObject } from '@/lib/model3d/modeling/poly/primitiveSource'
import type { ModelSceneTreeItem, ModelTreeVisibility } from '@/lib/model3d/inspection/modelSceneTree'
import { modelSceneDeletionTargets, removeModelSceneObjects, type ModelSceneDeletionTargets } from '@/lib/model3d/source/modelSceneDeletion'
import { renameModelSceneObject } from '@/lib/model3d/source/modelSceneRename'
import { setModelTreeFlag } from '@/lib/model3d/source/modelVisibility'
import { removeModelIkTracks, removeModelObjectTracks } from '@/lib/model3d/animation/removeInstanceTracks'
import { sameKeyTime } from '@/lib/timeline/authoring/keyTimePolicy'
import ContextMenu from '@/components/ui/ContextMenu'
import { PanelOwnerDocument } from '@/components/ui/panelOwnerDocument'
import { buildModelSceneContextMenu } from './model3d/modelSceneContextMenu'
import type { ModelViewportContextActions } from './model3d/modelViewportContextMenu'
import { primitiveReferenceRemovalReason } from '@/lib/model3d/modeling/poly/primitiveReference'
import type { ModelObjectCloneMode } from '@/lib/model3d/modeling/object-tools/copyModelObjects'
import { expandEdgeSelection, type EdgeSelectionAction } from '@/lib/model3d/modeling/poly/edgeSelection'
import { buildModelMeshContextMenu, modelMeshCommandSections } from './model3d/modelMeshContextMenu'
import { meshToolsForSelection, type MeshSelectionCommand, type MeshTool } from './model3d/modelMeshTools'
import type { ModelMeshInteraction } from './model3d/useModelMeshGesture'
import { fromModelMeters, modelMeasurement, updateModelMeasurement, type ModelMeasurementSettings } from '@/lib/model3d/measurement/modelMeasurement'
import { ModelMeasurementControls } from './model3d/ModelMeasurementControls'
import { ModelDesktopSettings, ModelDetailDesktopSettings } from './model3d/ModelDesktopSettings'
import { ModelToolbarDock } from './model3d/toolbars/ModelToolbarDock'
import { ModelToolbarSettings, useModelToolbars } from './model3d/toolbars/ModelToolbarSettings'
import { ModelToolbarBindings, type ModelToolbarActions } from './model3d/toolbars/modelToolbars'
import { ModelQuickAppearanceSettings, useModelQuickAppearancePreferences } from './model3d/quickAppearance/ModelQuickAppearanceSettings'
import type { ModelQuickAppearanceContent } from './model3d/quickAppearance/ModelQuickAppearance'
import { ModelExtrudeControls } from './model3d/ModelExtrudeControls'
import { ModelPolyToolControls } from './model3d/ModelPolyToolControls'
import { useModelViewportDefaults } from './model3d/useModelViewportDefaults'
import { ModelWorldDimensions } from './model3d/ModelWorldDimensions'
import { ModelScenePlacementInspector } from './model3d/ModelScenePlacementInspector'
import { ModelCameraInspector } from './model3d/ModelCameraInspector'
import { ModelBaseLightingInspector } from './model3d/ModelBaseLightingInspector'
import { ModelRenderPanel } from './model3d/ModelRenderPanel'
import { ModelRenderQueue } from './model3d/ModelRenderQueue'
import type { RenderSequenceSample } from './model3d/ModelRenderSequencePreview'
import type { ModelOutputSelection } from './model3d/ModelOutputExport'
import { useRenderOutputs } from './model3d/useRenderOutputs'
import renderStyles from './model3d/ModelRenderWorkspace.module.css'
import { desktopRender, type DesktopRenderJob, type RenderScope } from '@/components/desktop/desktopRender'
import { DesktopMenuSlot, editorMenuAction } from '@/components/desktop/DesktopMenuBar'
import { evaluateModelDetailFrame } from '@/lib/model3d/animation/evaluateModelDetailFrame'
import { modelWorkspaces, modelWorkspaceForShortcut, type ModelWorkspace } from './model3d/modelWorkspaces'
import { ModelWorkspaceNavigation } from './model3d/ModelWorkspaceNavigation'
import { ModelDesktopWorkspaceMenus, type ModelPanelRequest } from './model3d/ModelDesktopWorkspaceMenus'
import type { EditorStateReturn } from '@/app/hooks/useEditorState'
import { useEditorState } from '@/app/hooks/useEditorState'
import { useAssetCache } from '@/app/hooks/useAssetCache'
import { detailDrivenReason, type ItemDetailSession } from '@/lib/editor/detail'
import SchemaPanel from '@/components/PropertiesPanel/SchemaPanel'
import { DRAFT_HISTORY, DetailWorkspaceShell, detailButton } from './DetailWorkspaceShell'
import { useModelClipEditor } from './useModelClipEditor'
import { ModelContentTimeline, type ModelAnimationView } from './ModelContentTimeline'
import { ModelPanelDock } from './model3d/ModelPanelDock'
import { ModelEditingToolbar, ModelToolbox } from './model3d/ModelEditingToolbar'
import { MODELING_TOOLBOX_PANEL, MODEL_LOOK_AT_PANEL, modelDriverWorkspace, MODEL_WIRE_PANEL, MODEL_ANIMATION_LAYOUTS, readModelAnimationLayout, type ModelAnimationLayout } from './model3d/modelPanelLayout'
import { ModelWireFieldContext } from './model3d/ModelWireFieldContext'
import { lookAtWeightPaths, writeLookAtWeight } from '@/lib/model3d/links/lookAtWeight'
import { ModelLookAtLauncher, ModelLookAtPanel } from './model3d/ModelLookAtPanel'
import { ModelWirePanel } from './model3d/ModelWirePanel'
import { useModelWireEditor } from './model3d/useModelWireEditor'
import { useModelObjectTools, modelObjectToolLabels } from './model3d/ModelObjectToolsPanel'
import { ModelObjectArrayTool } from './model3d/ModelObjectArrayTool'
import { ModelObjectMirrorTool } from './model3d/ModelObjectMirrorTool'
import { MODELING_OBJECT_TOOL_PANEL, MODELING_SNAP_PANEL } from './model3d/modelPanelLayout'
import { ModelMeshInspectorTabs, type ModelMeshInspectorTab } from './model3d/ModelMeshInspectorTabs'
import { ModelEditPolyPanel } from './model3d/ModelEditPolyPanel'
import { modelingToolSections, type FaceMaterialAction } from './model3d/modelingToolSections'
import { ModelAnimationKeyProvider } from './model3d/ModelAnimationKeyContext'
import { modelChannels } from '@/lib/model3d/animation/modelChannels'
import { makeKeyframeLayerSnapshotCmd } from '@/lib/editor/commands-keyframe'
import { convertPolySelection, expandPolySelectionIds, polyComponentIds, stepPolySelection, supportsPolySelectionStep, updatePolySelection, type PolyEditSelection, type PolySelectionMode, type PolySelectionStepAction } from '@/lib/model3d/modeling/poly/editSelection'
import { topologyFingerprint } from '@/lib/model3d/modeling/stack/contracts'
import { componentsByVertex, facesByAngle, invertPolySelection, type PolyVertexSelectionMatch } from '@/lib/model3d/modeling/poly/polySelectionQueries'
import { makeRegistry } from '@/components/dock/registry'
import { activeSceneCamera, addSceneObject, cameraFromView, hasModelSceneTarget, SCENE_OBJECT_SELECTION_INSTANCE, updateSceneObject, withSceneLightType } from '@/lib/model3d/source/modelSceneObjects'
import { captureModelViewport } from '@/components/desktop/viewportPreviews'
import { defaultModelRenderSettings } from '@/lib/model3d/renderSettings/modelRenderSettings'
import { ModelSceneObjectInspector } from './model3d/ModelSceneObjectInspector'
import { DEFAULT_PRIMITIVE_UV_ID, editPrimitiveUv, editPrimitiveUvEdges, primitiveUvProjectionFaces, primitiveUvSource, projectPrimitiveUv } from '@/lib/model3d/uv/primitiveUvChannels'
import { bindImportedMaterialUv, editImportedUv, editImportedUvEdges, importedUvChannels, IMPORTED_UV_FACE_LIMIT, IMPORTED_UV_POINT_LIMIT, projectImportedUv } from '@/lib/model3d/uv/importedUvChannels'
import { BASE_UV_TILE } from '@/lib/model3d/uv/uvTiles'
import type { UvPoint, ModelUvChannel, ModelUvEdit, UvEdgeEdit } from '@/lib/model3d/uv/modelUvChannels'
import { evaluateMaterialTextureGraph, materialTextureUsesLayerStack } from '@/lib/model3d/material/evaluateMaterialTextureGraph'
import { MODEL_TEXTURE_INPUTS } from '@/lib/model3d/material/materialTextureInputs'
import type { MaterialTexturePortId } from '@/lib/model3d/material/materialGraph'
import { ModelUvControls } from './model3d/uv/ModelUvControls'
import { ModelUvUnwrapControls } from './model3d/uv/ModelUvUnwrapControls'
import { ModelUvQuadFlowControls } from './model3d/uv/ModelUvQuadFlowControls'
import { ModelUvRelaxControls } from './model3d/uv/ModelUvRelaxControls'
import { ModelUvBrushControls } from './model3d/uv/ModelUvBrushControls'
import { ModelUvPackControls } from './model3d/uv/ModelUvPackControls'
import { ModelUvJoinControls } from './model3d/uv/ModelUvJoinControls'
import { ModelUvTransformControls } from './model3d/uv/ModelUvTransformControls'
import { ModelUvQualityControls } from './model3d/uv/ModelUvQualityControls'
import { useModelUvQuality } from './model3d/uv/useModelUvQuality'
import { uvQualityColors, type UvQualityLayer } from './model3d/uv/uvQualityColors'
import { ModelUvProjectionControls } from './model3d/uv/ModelUvProjectionControls'
import { buildUvTopology, uvComponentFaces, uvCutCorners, uvCornerPointId } from '@/lib/model3d/uv/uvTopology'
import { useModelUvSelection } from './model3d/uv/useModelUvSelection'
import { useModelUvAtlasActions } from './model3d/uv/useModelUvAtlasActions'
import { ModelUvSelectionControls } from './model3d/uv/ModelUvSelectionControls'
import { useModelUvProjection } from './model3d/uv/useModelUvProjection'
import taskStyles from './model3d/ModelTaskWorkspace.module.css'
import { ModelUvAtlas, ModelUvInspector } from './model3d/uv/ModelUvWorkspace'
import { useModelUvAtlasDisplay } from './model3d/uv/useModelUvAtlasDisplay'
import { ModelTextureBakeControls, ModelTextureBakePreview, type AppliedMeshBake, type ModelBakePreviewView } from './model3d/texture/ModelTextureBakeControls'
import { ModelTextureInspector, ModelTexturePreview, ModelTexturePreviewDock } from './model3d/texture/ModelTextureWorkspace'
import { ModelTexturePreviewStrip } from './model3d/texture/ModelTexturePreviewStrip'
import { ModelTextureSetControls } from './model3d/texture/ModelTextureSetControls'
import { ModelTextureLayerControls } from './model3d/texture/ModelTextureLayerControls'
import { ModelTexturePaintPreview } from './model3d/texture/ModelTexturePaintPreview'
import { defaultTextureLayerValue, type TextureBrush, type TexturePaintMark, type TextureLayerValue } from '@/lib/model3d/texture/textureLayerSource'
import { assertTextureSetInventory, explicitModelBaseColorImage, modelTextureAssetIds, modelTextureInputImage, modelTextureSet, modelTextureTileSizes, retainModelTextureSets, textureAssignmentKey, withModelBaseColorImage, writeModelTextureSet, type ModelTextureAssignment, type ModelTextureSet } from '@/lib/model3d/texture/modelTextureSets'
import type { ComponentProps } from 'react'
import { ModelMaterialSlots } from './model3d/ModelMaterialSlots'
import { ModelMaterialNodes, type MaterialNodeSelection } from './model3d/material/ModelMaterialNodes'
import { createMaterialNode, type AddMaterialNode } from './model3d/material/materialNodeCreation'
import type { MaterialGraphCamera } from './model3d/material/useMaterialGraphNavigation'
import { modelMaterialName, modelMaterialTarget } from './model3d/material/modelMaterialTarget'
import { importedMaterialSlots } from './model3d/material/importedMaterialView'
import { MaterialAssignmentControls, type MaterialReplacement } from './model3d/material/MaterialAssignmentControls'
import { useMaterialWorkspaceAssignment } from './model3d/material/useMaterialWorkspaceAssignment'
import type { OpenModelMaterial } from '@/lib/model3d/material/modelMaterialAssignment'
import { ensureExplicitModelMaterial, resolveModelMaterialSlot } from '@/lib/model3d/material/modelMaterialSlot'
import { editImportedMaterialBinding, importedMaterialSurface } from '@/lib/model3d/material/importedMaterialBindings'
import { importedUvTextureSources, type ImportedUvTextureSource } from '@/lib/model3d/texture/importedUvTextureSources'
import { embeddedTextureDraft } from '@/lib/model3d/texture/embeddedTextureDraft'
import { editPrimitiveMaterial, primitiveSlotSurface, type PrimitiveMaterialScope } from '@/lib/model3d/modeling/poly/primitiveMaterialSlots'
import type { ModelMaterial } from '@/lib/model3d/content/types'
import { ModelRigInspector, ModelRigSkeleton } from './model3d/rig/ModelRigWorkspace'
import { ModelRigTools, type RigTool } from './model3d/rig/ModelRigTools'
import { filterModelRenderTarget } from '@/lib/model3d/render/modelRenderTarget'
import { ModelFaceGeometry } from './model3d/rig/ModelFaceTools'
import { ModelFaceInventory } from './model3d/rig/ModelFaceInventory'
import { ModelAnimationTasks, type ModelAnimationTask } from './model3d/ModelAnimationTasks'
import type { ModelRigPreview } from '@/lib/model3d/rig/modelRigPreview'
import { FootContacts } from './model3d/rig/FootContacts'
import { withModelIk, type ModelIkSettings } from '@/lib/model3d/rig/modelRigSource'
import { ModelAnimationTransport } from './model3d/ModelAnimationTransport'
import { ModelCurveEditor } from './ModelCurveEditor'
import { ModelAnimatedRigControls } from './model3d/rig/ModelAnimatedRigControls'
import { ModelExportWorkspace, ModelSceneExportDialog } from './model3d/ModelExportWorkspace'
import { useModelExportPanel } from './model3d/ModelExportPanel'
import { ModelExportComposition } from './model3d/ModelExportComposition'
import styles from './ItemDetailWorkspace.module.css'

/** Model-specific content adapter inside the common detail shell. Only the
 * selected private clip is projected into the local Timeline. Sampled values
 * feed inspection/rendering; edits go through validated native key commands.
 * Imported GLB skeleton/animation data remains outside this numeric clip editor.
 */
export function ModelDetailWorkspace({ session, editor: main, onClose, desktop, projectKey, onApplied, onLinkedTextureChange, onModelWorkspaceChange, initialModelSelection }: {
  session: ItemDetailSession; editor: EditorStateReturn; timeMs: number; onClose(): void; desktop?: boolean; projectKey?: string; onApplied?(image: string | undefined): void
  onLinkedTextureChange?(editor?: React.ReactElement): void
  onModelWorkspaceChange?(workspace: ModelWorkspace): void
  initialModelSelection?: { instanceId: string; nodeId?: string }
}) {
  const content = session.animation!
  const [workspace, setWorkspace] = useState<ModelWorkspace>('modeling')
  const analyticsWorkspace = desktop ? `3d_${workspace}` as const : undefined
  // ModelClipDraft.model enforces an immutable project asset prefix. The
  // parent owns it until Apply/Cancel, even across private Undo and Redo.
  const historyPolicy = useMemo(() => ({ ...DRAFT_HISTORY, borrowedAssets: content.initial.assets }), [content])
  const draft = useEditorState(content.initial, undefined, historyPolicy, analyticsWorkspace)
  useEffect(() => { onModelWorkspaceChange?.(workspace) }, [onModelWorkspaceChange, workspace])
  const [simulationTask, setSimulationTask] = useState<ModelSimulationTask>('particles')
  const simulationPanelId = useId()
  const particleTask = workspace === 'simulation' && simulationTask === 'particles'
  const [workspaceShortcut, setWorkspaceShortcut] = useState<{ key: string }>()
  const toolbarProfile = useModelToolbars()
  const quickAppearanceProfile = useModelQuickAppearancePreferences()
  const [toolbarBindings] = useState(() => new ModelToolbarBindings())
  const [toolbarRenderRequest, setToolbarRenderRequest] = useState<{ consume(): void }>()
  const [scenePlacementSelected, setScenePlacementSelected] = useState(false)
  const renderScope: RenderScope | undefined = desktop && desktopRender() ? [projectKey, session.layer.id] : undefined
  const [dockExport, setDockExport] = useState(false)
  const [linkedTextureEditor, setLinkedTextureEditor] = useState<React.ReactElement>()
  const exportPanel = useModelExportPanel(!!renderScope && !linkedTextureEditor)
  const renderOutputs = useRenderOutputs(renderScope, exportPanel.detached || workspace === 'render' || workspace === 'export')
  const [revealRenderViewport, setRevealRenderViewport] = useState(0)
  const [renderReview, setRenderReview] = useState(false)
  const [renderSequenceSample, setRenderSequenceSample] = useState<RenderSequenceSample>()
  const showRenderSequenceSample = useCallback((sample?: RenderSequenceSample) => {
    setRenderSequenceSample(current => current?.cameraId === sample?.cameraId && current?.timeMs === sample?.timeMs ? current : sample)
    if (sample) setRenderReview(false)
  }, [])
  const [sceneExport, showSceneExport] = useState(false)
  const [renderRecall, setRenderRecall] = useState<{ job: DesktopRenderJob; note?: string }>()
  useEffect(() => { if (workspace !== 'render') setRenderRecall(undefined) }, [workspace])
  const [selectedJobId, setSelectedJobId] = useState<string>()
  const [selectedFrames, setSelectedFrames] = useState<ReadonlyMap<string, number>>(() => new Map())
  const completedOutputs = renderOutputs.jobs.filter(job => job.state === 'completed')
  const activeOutput = completedOutputs.find(job => job.id === selectedJobId) ?? completedOutputs[0]
  const previewOutput = renderOutputs.jobs.find(job => job.id === selectedJobId) ?? renderOutputs.jobs[0]

  /** Remember each job's chosen frame across the Render queue and Export. */
  const selectFrame = (id: string, frame: number) => setSelectedFrames(current => new Map(current).set(id, frame))
  const reviewOutput = (id: string) => {
    setRenderReview(true)
    setSelectedJobId(id)
    setRevealRenderViewport(request => request + 1)
  }
  /** A second command focuses the current window. Blocked windows fall back to the dock. */
  const openExport = () => {
    if (dockExport || !exportPanel.open()) setWorkspace('export')
  }
  const exportOutput = (id: string) => { setSelectedJobId(id); openExport() }
  const output: ModelOutputSelection | undefined = renderScope ? {
    scope: renderScope, completed: completedOutputs, job: activeOutput,
    frame: activeOutput ? selectedFrames.get(activeOutput.id) ?? 1 : 1,
    onSelect: setSelectedJobId, onFrame: frame => { if (activeOutput) selectFrame(activeOutput.id, frame) },
    onRender: () => { exportPanel.close(); setWorkspace('render') }, loading: renderOutputs.loading, error: renderOutputs.error,
  } : undefined
  const simulationAvailable = !!desktop && !!session.projectModel
  const model = useModelClipEditor(content, draft, {
    simulationPlayback: simulationAvailable && workspace === 'simulation', inMotion: workspace === 'animation', staticSetup: workspace === 'rig',
  })
  const { handlePause: pauseModel } = model.playback
  useEffect(() => { if (workspace === 'rig') pauseModel() }, [workspace, pauseModel])
  const [selected, setSelected] = useLayerSelectionState(() => createLayerSelection(initialModelSelection?.nodeId
    ? [modelSelectionKey({ instanceId: initialModelSelection.instanceId, nodeId: initialModelSelection.nodeId })] : []))
  const [isolatedKeys, setIsolatedKeys] = useState<readonly string[] | undefined>()
  const [sceneTargetKey, setSceneTargetKey] = useState<string>()
  const [menu, setMenu] = useState<({ x: number; y: number; anchor?: HTMLElement; actions?: ModelViewportContextActions } & (
    | { kind: 'scene'; keys: readonly string[]; target?: ModelSelection; visibility?: ModelTreeVisibility; rename?: { id: string; name: string } }
    | { kind: 'mesh'; objectId: string }
  )) | null>(null)
  const contextMenu = menu?.kind === 'scene' ? menu : null
  const [renameRequest, setRenameRequest] = useState<{ id: string; name: string } | null>(null)
  const [editSelection, setEditSelection] = useState<PolyEditSelection | null>(null)
  const [softSelection, setSoftSelection] = useState(defaultPolySoftSelection)
  const [vertexMatch, setVertexMatch] = useState<PolyVertexSelectionMatch>('any')
  const [faceSelectionAngle, setFaceSelectionAngle] = useState(30)
  const [propertiesTab, setPropertiesTab] = useState<ModelMeshInspectorTab>('object')
  const [nativeUvGizmo, setNativeUvGizmo] = useState<UvModifierGizmo>()
  const [importedUvGizmo, setImportedUvGizmo] = useState<UvGizmoControls>()
  const [importedUvMapPreview, setImportedUvMapPreview] = useState<Model3DData>()
  const [candidate, setCandidate] = useState('')
  const [focused, setFocused] = useState(false)
  const [worldMeasurement, setWorldMeasurement] = useState<{ source: Model3DData; key: string; value: ModelWorldMeasurement | null } | null>(null)
  const selection = selected.primaryId ? modelSelectionFromKey(selected.primaryId) : undefined
  const { setSelectedKeys } = model
  useEffect(() => { setSelectedKeys(new Set()) }, [selection?.instanceId, selection?.nodeId, setSelectedKeys])
  const [sceneObjectToFrame, setSceneObjectToFrame] = useState<string>()
  useEffect(() => {
    if (sceneObjectToFrame && selection?.nodeId !== sceneObjectToFrame) setSceneObjectToFrame(undefined)
  }, [sceneObjectToFrame, selection?.nodeId])
  const selections = useMemo(() => Array.from(selected.selectedIds, modelSelectionFromKey), [selected.selectedIds])
  const isolated = useMemo(() => isolatedKeys?.map(modelSelectionFromKey), [isolatedKeys])
  const isolatedKeySet = useMemo(() => isolatedKeys && new Set(isolatedKeys), [isolatedKeys])
  /** Measure changes from explicit 3D picks, independently of automatic creation focus. */
  const measureSelection = () => editorAnalytics.selected('model_object', `3d_${workspace}`, 'user')
  const select = (next?: ModelSelection, mode: SelectionMode = 'replace', fromUser = false) => {
    setSceneTargetKey(undefined)
    setScenePlacementSelected(false)
    setSelected(current => combineLayerSelection(current, next ? [modelSelectionKey(next)] : [], mode),
      fromUser ? measureSelection : undefined)
  }
  const selectMany = (next: readonly ModelSelection[], mode: SelectionMode, fromUser = false) => {
    setSceneTargetKey(undefined)
    setScenePlacementSelected(false)
    setSelected(current => combineLayerSelection(current, next.map(modelSelectionKey), mode),
      fromUser ? measureSelection : undefined)
  }
  const selectFromUser = (target?: ModelSelection, mode: SelectionMode = 'replace') => select(target, mode, true)
  const selectManyFromUser = (targets: readonly ModelSelection[], mode: SelectionMode) => selectMany(targets, mode, true)
  const toggleIsolation = () => setIsolatedKeys(current => current ? undefined : Array.from(selected.selectedIds))
  const [panelRequest, setPanelRequest] = useState<ModelPanelRequest & { workspace: ModelWorkspace }>()
  const [duplicationRequest, setDuplicationRequest] = useState<ModelDuplicationRequest & { selection: readonly ModelSelection[] }>()
  const [toolsHost, setToolsHost] = useState<HTMLDivElement | null>(null)
  const [creationOwner, setCreationOwner] = useState<number>()
  const [animationTask, setAnimationTask] = useState<ModelAnimationTask>('skeleton')
  const [poseDriverReadout, setPoseDriverReadout] = useState<{
    instanceId: string; revision: string; value: NonNullable<ModelRigProjection['poseDriverMeasurement']>
  }>()
  const [animationLayout, setAnimationLayout] = useState<ModelAnimationLayout>('timeline')
  const [motionPaths, setMotionPaths] = useState(false)
  const [motionGhost, setMotionGhost] = useState(false)
  const animationLayoutKey = `chorono.modelAnimationLayout.v1.${JSON.stringify([session.source.composition.id, content.owner.id])}`
  useEffect(() => {
    try { setAnimationLayout(readModelAnimationLayout(localStorage.getItem(animationLayoutKey))) } catch { /* Layout remains usable in memory. */ }
  }, [animationLayoutKey])
  /** Apply a view-only layout without changing the clip, selection or playhead. */
  const chooseAnimationLayout = (value: ModelAnimationLayout) => {
    setAnimationLayout(value)
    try { localStorage.setItem(animationLayoutKey, value) } catch { /* Layout remains usable in memory. */ }
  }
  const inMotion = workspace === 'animation'
  const rigTask = workspace === 'rig' ? animationTask : undefined
  const [uvSet, setUvSet] = useState('UV0')
  const [uvViewTile, setUvViewTile] = useState(BASE_UV_TILE)
  const [uvTextureVisible, setUvTextureVisible] = useState(true)
  const [uvTextureReference, setUvTextureReference] = useState<{ scope: string; tile: number; assetId: string }>()
  const [preferUvReference, setPreferUvReference] = useState(false)
  const [materialFocusPort, setMaterialFocusPort] = useState<MaterialTexturePortId>()
  const [uvPick, setUvPick] = useState(true)
  const [uvEditTarget, setUvEditTarget] = useState<{ objectId: string; meshId?: string; channelId: string; pointId?: string }>()
  const textureReturnWorkspace = useRef<ModelWorkspace>()
  const paintingTexture = !!linkedTextureEditor
  const [textureIndex, setTextureIndex] = useState(0)
  const [texturePort, setTexturePort] = useState<MaterialTexturePortId>('map')
  const [textureDisplay, setTextureDisplay] = useState<'set' | 'embedded'>('set')
  const [textureLayerId, setTextureLayerId] = useState<string>()
  const [reprojection, setReprojection] = useState<TextureReprojectionView>()
  const [bakePreview, setBakePreview] = useState<ModelBakePreviewView>()
  const [textureMaskEditId, setTextureMaskEditId] = useState<string>()
  const [polygonFillMode, setPolygonFillMode] = useState<TexturePolygonFillMode>()
  const [textureFaces, setTextureFaces] = useState<{ scope: string; source: Model3DData; domain?: TextureFaceIdDomain }>()
  const [maskBrushValue, setMaskBrushValue] = useState(1)
  const [surfaceBrush, setSurfaceBrush] = useState({ enabled: false, diameter: 42 })
  const [brushSettings, setBrushSettings] = useState<Omit<TextureBrush, 'value'>>({
    operation: 'paint', diameter: 96, spacing: .2, flow: 1, opacity: 1, hardness: .85,
  })
  const [brushValues, setBrushValues] = useState<Partial<Record<MaterialTexturePortId, TextureLayerValue>>>({})
  const [chosenMaterialSlot, setChosenMaterialSlot] = useState<{ owner: string; id: string }>()
  const materialId = selection && chosenMaterialSlot?.owner === modelSelectionKey(selection) ? chosenMaterialSlot.id : undefined
  /** Slot IDs are local to a model part. Do not borrow a similarly named slot
   * on the next selected object. */
  const setMaterialId = (id: string, owner = selection) => {
    if (owner) setChosenMaterialSlot({ owner: modelSelectionKey(owner), id })
  }
  const [materialNode, setMaterialNode] = useState<{ target: string; node: MaterialNodeSelection }>()
  const [focusMaterialChooser, setFocusMaterialChooser] = useState(false)
  const materialGraphCameras = useRef(new Map<string, MaterialGraphCamera>())
  const [weightBrush, setWeightBrush] = useState(defaultNativeWeightBrush)
  const [paintingWeights, setPaintingWeights] = useState(false)
  const [rigMeshChoice, setRigMeshChoice] = useState<{ owner: string; id: string }>()
  const [nativeBoneId, setNativeBoneId] = useState('bone_root')
  const [rigTool, setRigTool] = useState<RigTool>('motion')
  const [rigPreview, setRigPreview] = useState<ModelRigPreview>()
  const [initialCamera] = useState<ModelViewCamera>(() => ({ ...content.owner.model3d!.camera, roll: content.owner.model3d!.camera.roll ?? 0,
    projection: content.owner.model3d!.content?.view.projection ?? 'perspective', orthoHeight: content.owner.model3d!.content?.view.orthoHeight ?? 2.8 }))
  const viewportMemory = useRef(new Map<string, ModelViewportPreferences>())
  const activeViewportView = useRef<ModelViewCamera>()
  const rememberActiveViewportView = useCallback((camera: ModelViewCamera) => { activeViewportView.current = camera }, [])
  const { defaults: viewportDefaults, update: updateViewportDefaults } = useModelViewportDefaults()
  const viewportStorageKey = `chorono.modelViewport.v1.${JSON.stringify([session.source.composition.id, content.owner.id, workspace])}`
  const viewportLayout = useModelViewportLayoutState(viewportStorageKey, initialCamera, viewportMemory.current, workspace === 'rig')
  const extrusion = useFaceExtrude(draft, model, editSelection, workspace === 'modeling'
    && main.getRevision() === session.revision && !session.document.aborted, setEditSelection)
  const polyTools = usePolyEditTools(draft, model, editSelection, workspace === 'modeling'
    && main.getRevision() === session.revision && !session.document.aborted, setEditSelection)
  const data = model.previewLayer.model3d!, assetKey = [...modelAssetIds(data), ...modelTextureAssetIds(data, false), candidate].join('|')
  const previewSequence = workspace === 'render' && !renderReview ? renderSequenceSample : undefined
  const sequencePose = useMemo(() => previewSequence
    ? evaluateModelDetailFrame(model.previewScene, content.owner.id, previewSequence.timeMs).layer.model3d
    : undefined, [previewSequence, model.previewScene, content.owner.id])
  const { width: outputWidth, height: outputHeight } = data.render ?? defaultModelRenderSettings()
  const keyActions = inMotion && model.timeline && model.context ? {
    canKey: new Set(modelChannels(data)),
    keyed: new Set(model.timeline.tracks.filter(track => track.keyframes.some(key => sameKeyTime(key.timeMs, model.playback.currentTimeMs)))
      .map(track => track.target.replace(`layers.${content.owner.id}.`, ''))),
    setKey(path: string) {
      model.playback.handlePause()
      model.editor.dispatchCommand(makeKeyframeLayerSnapshotCmd(model.timeline!.id, model.previewLayer,
        model.playback.currentTimeMs, [path], model.context!))
    },
  } : null
  const stale = main.getRevision() !== session.revision || session.document.aborted
  const duplicationData = draft.getCommittedScene().layers[0].model3d!
  const objectToolsSession = useModelObjectTools(duplicationData,
    JSON.stringify([workspace, selected.primaryId, Array.from(selected.selectedIds), editSelection?.objectId, stale]))
  const { tool: activeObjectTool, close: closeObjectTools } = objectToolsSession
  useEffect(() => {
    if (workspace !== 'modeling' || editSelection || stale) closeObjectTools()
  }, [workspace, editSelection, stale, closeObjectTools])

  const demanded = useMemo(() => draft.scene.assets.filter(a => assetKey.split('|').includes(a.id)), [draft.scene.assets, assetKey])
  const [modelLoadError, setModelLoadError] = useState<string | null>(null)
  const assets = useAssetCache(demanded, { onModelError: setModelLoadError })
  const simulation = useModelSimulation(model, content, simulationAvailable, workspace === 'simulation', previewSequence?.timeMs)
  const particleBake = useModelParticleBake(draft, content,
    () => main.getRevision() === session.revision && !session.document.aborted, model.playback.currentTimeMs)
  const bakePreviewInstanceId = workspace === 'simulation' && particleBake.previewing
    ? particleBake.ready?.clip.identity.systemInstanceId : undefined
  const particleFrames = useMemo(() => {
    if (!bakePreviewInstanceId) return simulation.frames
    const frames = simulation.frames.filter(frame => frame.identity.systemInstanceId !== bakePreviewInstanceId)
    return particleBake.frame ? [...frames, particleBake.frame] : frames
  }, [bakePreviewInstanceId, simulation.frames, particleBake.frame])
  const lookup = useMemo(() => Object.assign(modelResourceLookup(assets), { simulationFrames: particleFrames }), [assets, particleFrames])
  const initialInstance = useRef(initialModelSelection?.nodeId ? undefined : initialModelSelection?.instanceId)
  useEffect(() => {
    const instanceId = initialInstance.current
    if (!instanceId) return
    const resource = lookup(data.content?.instances[instanceId]?.assetId ?? data.assetId)
    if (!resource) return
    initialInstance.current = undefined
    const node = resource.inventory?.nodes[0]
    if (node) setSelected(selection => selection.primaryId ? selection : createLayerSelection([modelSelectionKey({ instanceId, nodeId: node.id })]))
  }, [data, lookup])
  const primary = lookup(data.assetId)
  /** Prepare a solver-free Render reader from one committed draft and retain its cache until output completes. */
  const prepareRenderCapture = async (startMs: number, fps: number, frameCount: number, signal: AbortSignal, target?: ModelRenderTarget) => {
    session.document.throwIfAborted()
    const committed = draft.getCommittedScene()
    const channels = { ...committed, timelines: model.previewScene.timelines }
    const source = content.model(committed)
    const sources = assetSourcePool.retainAssets(committed.assets)
    try {
      const particles = target?.mode === 'only' ? undefined
        : await prepareModelParticleRenderCapture(committed, source, content.owner.id, { startMs, fps, frameCount }, signal)
      return {
        modelSourceHash: session.source.layers.some(l=>l.id===content.owner.id)
          ? modelBoxSourceHash({...session.source,assets:committed.assets},{...content.owner,model3d:source}) : undefined,
        capture(timeMs: number, width: number, height: number, cameraId?: string) {
          signal.throwIfAborted()
          session.document.throwIfAborted()
          const sampled = evaluateModelDetailFrame(channels, content.owner.id, timeMs).layer
          return captureModelRenderGlb(channels, sampled, timeMs, width, height, particles?.framesAt(timeMs) ?? [], signal, target, cameraId)
        },
        release() { particles?.release(); sources.release() },
      }
    } catch (error) {
      sources.release()
      throw error
    }
  }
  const selectedResource = selection ? lookup(data.content?.instances[selection.instanceId]?.assetId ?? data.assetId) : primary
  const selectedNativeMesh = selection?.instanceId === PRIMITIVE_SELECTION_INSTANCE
    ? data.modeling?.objects.find(object => object.id === selection.nodeId) : undefined
  const selectedPrimitive = selectedNativeMesh?.referenceOf ? undefined : selectedNativeMesh
  const modifierTool = usePolyStackEditor(draft, model, selectedPrimitive?.id,
    !stale && (workspace === 'modeling' && propertiesTab === 'modifiers'), !stale)
  const nativeRigObject = rigTask && selections.length === 1 ? selectedPrimitive : undefined
  const nativeRigEnabled = !!nativeRigObject && !stale && !nativeRigObject.frozen && nativeRigObject.visible !== false
  const nativeRigCommand = (source: NativeSkinSource | null, label = source ? 'Edit native Skin' : 'Remove native Skin') => modelClipCommand(content, label, scene => {
    const layer = scene.layers[0]
    const model3d = withNativeSkin(layer.model3d!, nativeRigObject!.id, source)
    return { ...scene, layers: [{ ...layer, model3d }] }
  })
  const nativeRigPreview = useModelCommandPreview<NativeSkinSource>(draft, model, nativeRigEnabled, nativeRigObject?.id,
    (_basis, source) => nativeRigCommand(source), undefined, true)
  const previewStack = nativeRigPreview.data?.modeling?.objects.find(object => object.id === nativeRigObject?.id)?.modifierStack
  // Sample the staged Skin on the current clip frame. The structural command
  // is prepared from the unsampled draft, so use only its changed stack.
  const nativeRigFrame = useMemo(() => nativeRigObject && previewStack && previewStack !== nativeRigObject.modifierStack
    ? updatePrimitive(data, nativeRigObject.id, object => ({ ...object, modifierStack: previewStack })) : undefined,
  [data, nativeRigObject, previewStack])
  const nativeSkin = nativeRigPreview.value ?? nativeSkinRecord(nativeRigObject)?.settings.source
  const activeNativeBone = nativeSkin ? resolveNativeBone(nativeSkin, nativeBoneId).id : undefined
  const editNativeSkin = (source: NativeSkinSource | null, label?: string) => {
    if (!nativeRigEnabled || draft.isTransactionActive()) return false
    model.playback.handlePause()
    const basis = draft.getCommittedScene()
    model.editor.dispatchCommand(nativeRigCommand(source, label))
    return draft.getCommittedScene() !== basis
  }
  const skinObjectId = nativeRigObject?.id
  const skinTest = useNativeSkinTestPose(nativeRigFrame ?? data, rigTask === 'weights' && nativeRigEnabled ? skinObjectId : undefined)
  useEffect(() => { setPaintingWeights(false) }, [rigTask, skinObjectId])
  const activeWeightBone = nativeSkin?.bones.find(bone => bone.id === activeNativeBone && bone.deform)
  const weightPaintEnabled = paintingWeights && rigTask === 'weights' && nativeRigEnabled && !nativeRigPreview.active
    && !!activeWeightBone && !nativeSkin?.lockedBoneIds?.includes(activeWeightBone.id)
  const weightMesh = useMemo(() => nativeRigObject ? nativeSkinInputMesh(nativeRigObject) : undefined, [nativeRigObject])
  const weightTool: ModelWeightPaint | undefined = weightPaintEnabled && skinObjectId && weightMesh && nativeSkin && activeWeightBone ? {
    objectId: skinObjectId, boneId: activeWeightBone.id, mesh: weightMesh, source: nativeSkin, brush: weightBrush,
    begin: () => {
      if (draft.isTransactionActive()) return undefined
      const basis = draft.getCommittedScene()
      return source => {
        if (basis !== draft.getCommittedScene() || draft.isTransactionActive()
          || main.getRevision() !== session.revision || session.document.aborted)
          throw new Error('The scene changed during Weight Paint. Start a new stroke.')
        model.editor.dispatchCommand(nativeRigCommand(source, 'Paint Skin weights'))
      }
    },
  } : undefined
  const selectedSceneObject = selection?.instanceId === SCENE_OBJECT_SELECTION_INSTANCE
    ? data.sceneObjects?.objects.find(object => object.id === selection.nodeId) : undefined
  const selectedSceneTargetKey = sceneTargetKey === selected.primaryId && hasModelSceneTarget(selectedSceneObject) ? sceneTargetKey : undefined
  useEffect(() => {
    if (sceneTargetKey && !selectedSceneTargetKey) setSceneTargetKey(undefined)
  }, [sceneTargetKey, selectedSceneTargetKey])
  /** A target is a pivot of an existing object. Keep its owner in the shared
   * selection for the Inspector and source commands, with a separate UI key. */
  const selectSceneTarget = (ownerKey: string) => {
    if (stale || draft.isTransactionActive()) return
    const owner = modelSelectionFromKey(ownerKey)
    if (owner.instanceId !== SCENE_OBJECT_SELECTION_INSTANCE) return
    const object = data.sceneObjects?.objects.find(candidate => candidate.id === owner.nodeId)
    if (!hasModelSceneTarget(object) || object?.frozen) return
    setSelected(createLayerSelection([ownerKey]))
    setSceneTargetKey(ownerKey)
  }
  const selectedNode = selectedResource?.inventory?.nodes.find(node => node.id === selection?.nodeId)
  const selectedAssembly = selection?.nodeId === MODEL_INSTANCE_NODE_ID
  const selectedShape = selection?.instanceId === SHAPE_SELECTION_INSTANCE ? data.shapes?.objects.find(o => o.id === selection.nodeId) : undefined
  const activeObject = selectedShape?.name ?? selectedNativeMesh?.name ?? selectedSceneObject?.name ?? selectedNode?.name
    ?? (selectedAssembly && selection ? data.content?.instances[selection.instanceId]?.name ?? 'Model' : undefined)
  const activeSelectionName = selectedSceneTargetKey ? `${activeObject} Target` : activeObject
  const inspectImportedSource = workspace === 'material' || workspace === 'animation' || workspace === 'rig' || workspace === 'uv'
    || workspace === 'modeling' && (!!selectedNode || selectedAssembly || propertiesTab === 'modifiers')
  const inspectorData = useMemo(() => inspectImportedSource && primary?.inventory && !primary.isExplicitEmptyScene
    ? withModelContent(data, primary.inventory) : data, [inspectImportedSource, primary, data])
  const instanceId = (selectedNode || selectedAssembly) && selection ? selection.instanceId : 'primary'
  const instance = inspectorData.content?.instances[instanceId]
  const authoredIk=draft.scene.layers[0]?.model3d?.content?.instances[instanceId]?.rig?.ik
  const authoredDriver = draft.scene.layers[0]?.model3d?.content?.instances[instanceId]?.poseDriver
  const reportPoseDriver = useCallback((value: ModelRigProjection['poseDriverMeasurement']) => {
    const revision = instance?.revision
    setPoseDriverReadout(current => !revision || !value ? undefined
      : current?.instanceId === instanceId && current.revision === revision
        && current.value.angleDegrees === value.angleDegrees && current.value.position === value.position
        ? current : { instanceId, revision, value })
  }, [instanceId, instance?.revision])
  const selectedRigTargets = useMemo(() => {
    if (!rigTask) return []
    return rigViewportSelections(selections, id =>
      (id === 'primary' ? primary : lookup(inspectorData.content?.instances[id]?.assetId ?? ''))?.inventory)
  }, [rigTask, selections, primary, lookup, inspectorData.content])
  const liveRigViewportTargets = useMemo(() => {
    const keys = new Set<string>()
    if (!rigTask) return keys
    for (const target of selectableModelObjects(inspectorData, primary, lookup)) {
      if (target.instanceId === SCENE_OBJECT_SELECTION_INSTANCE) continue
      keys.add(modelSelectionKey(target))
      if (target.instanceId !== PRIMITIVE_SELECTION_INSTANCE && target.instanceId !== SHAPE_SELECTION_INSTANCE)
        keys.add(modelSelectionKey({ instanceId: target.instanceId, nodeId: MODEL_INSTANCE_NODE_ID }))
    }
    return keys
  }, [rigTask, inspectorData, primary, lookup])
  const retainedRigTargets = useRigViewportTargets(rigTask, selectedRigTargets, liveRigViewportTargets)
  const importedRigNode = (rigTask === 'skeleton' || rigTask === 'pose') && selections.length === 1 && selectedNode && instance
    ? selectedNode.id : undefined
  const importedRigOwner = importedRigNode && `${instanceId}:${importedRigNode}`
  const rigMeshes = importedRigNode ? selectedResource?.inventory?.uvMeshes?.[importedRigNode] : undefined
  const rigMesh = rigMeshes?.find(mesh => rigMeshChoice?.owner === importedRigOwner && mesh.id === rigMeshChoice?.id) ?? rigMeshes?.[0]
  const importedTarget: ModelUvFaceTarget | undefined = importedRigNode && rigMesh ? { instanceId, nodeId: importedRigNode, meshId: rigMesh.id } : undefined
  const importedRestMesh = useMemo(() => importedRigNode && rigMesh && rigMesh.vertexCount <= IMPORTED_RIG_VERTEX_LIMIT && rigMesh.triangleCount <= IMPORTED_RIG_TRIANGLE_LIMIT
    ? selectedResource?.readRigMesh?.(importedRigNode, rigMesh.id) : undefined, [selectedResource, importedRigNode, rigMesh])
  const importedRigEnabled = !!importedRestMesh && !stale && !!instance && !!importedRigNode && instance.visible !== false && !instance.frozen
    && !!instance.nodes[importedRigNode]?.visible && !instance.nodes[importedRigNode]?.frozen
  const importedSkin = useImportedLoopSkin(content, draft, model, inspectorData, importedTarget, importedRestMesh?.bind, primary?.inventory, selectedResource?.inventory, importedRigEnabled)
  const activeImportedBone = importedSkin.source && resolveNativeBone(importedSkin.source, nativeBoneId).id
  const importedBoneMeshId = importedTarget?.meshId
  const importedBoneSpace = useMemo(() => rigTask === 'pose' && importedRigEnabled && importedSkin.base && importedRigNode && importedBoneMeshId
    ? primary?.inspector?.uvWorldMatrix?.(inspectorData, { instanceId, nodeId: importedRigNode, meshId: importedBoneMeshId }, lookup) : undefined,
  [rigTask, importedRigEnabled, importedSkin.base, importedRigNode, importedBoneMeshId, instanceId, primary, inspectorData, lookup])
  const importedPoseTarget = importedSkin.scope && importedSkin.base && importedBoneSpace ? {
    scope: importedSkin.scope, source: importedSkin.base, meshToWorld: importedBoneSpace,
    commit: (basis: ReturnType<typeof draft.getCommittedScene>, source: NativeSkinSource) =>
      draft.getCommittedScene() === basis && importedSkin.edit(source, 'Move Posed Joint'),
  } : undefined
  const manualRig = useModelBoneAuthoring({ basis: draft.getCommittedScene(), source: data,
    nativeObject: nativeRigObject, selectedBone: nativeBoneId, onNativeBone: setNativeBoneId,
    mode: rigTask === 'skeleton' ? 'rest' : rigTask === 'pose' && (nativeRigObject || importedPoseTarget || !selection) ? 'pose' : undefined,
    blocked: stale || !!nativeRigObject && !nativeRigEnabled || nativeRigPreview.active
      || importedSkin.preview.active || draft.isTransactionActive(),
    detachedDefault: !selection || selection.instanceId === PRIMITIVE_SELECTION_INSTANCE,
    importedPoseTarget,
    onBound: target => { select(target); setAnimationTask('weights') },
    apply: (basis, label, edit) => {
      if (stale || draft.isTransactionActive() || draft.getCommittedScene() !== basis) return false
      model.playback.handlePause()
      model.editor.dispatchCommand(modelClipCommand(content, label, scene => {
        const layer = scene.layers[0], model3d = edit(layer.model3d!)
        return model3d === layer.model3d ? scene : { ...scene, layers: [{ ...layer, model3d }] }
      }))
      return draft.getCommittedScene() !== basis
    },
  })
  // A face can span material nodes and sibling meshes. Keep the active
  // instance visible even when it has no skeleton to select after reopening.
  const faceViewport = useMemo(() => {
    if (rigTask !== 'pose' || rigTool !== 'face' || selections.length > 1 ||
      (selection && !selectedNode && !selectedAssembly)) return
    const target = {instanceId,nodeId:MODEL_INSTANCE_NODE_ID}
    if (liveRigViewportTargets.has(modelSelectionKey(target))) return [target]
  },[rigTask,rigTool,selections.length,selection?.instanceId,selection?.nodeId,selectedNode,selectedAssembly,instanceId,liveRigViewportTargets])
  const rigViewportIsolation = rigTask && !manualRig.picking ? faceViewport ?? retainedRigTargets : undefined
  const importedBoneNodeId = importedTarget?.nodeId
  const boneDragFrame = useMemo(() => {
    if (!manualRig.poseSource) return
    if (nativeRigObject) return previewNativeSkinTransforms(data, nativeRigObject.id, manualRig.poseSource)
    if (importedBoneNodeId && importedBoneMeshId) return previewImportedSkinTransforms(inspectorData,
      { instanceId, nodeId: importedBoneNodeId, meshId: importedBoneMeshId }, manualRig.poseSource)
  }, [data, inspectorData, instanceId, nativeRigObject, importedBoneNodeId, importedBoneMeshId, manualRig.poseSource])
  const buildImportedChain = useCallback((mesh: Parameters<typeof importedLoopChain>[0], loops: Parameters<typeof importedLoopChain>[1],
    ids: Parameters<typeof importedLoopChain>[2], source?: NativeSkinSource) =>
    importedLoopChain(mesh, loops, ids, source, importedRestMesh?.bind), [importedRestMesh])
  const loopOwner = nativeRigObject?.id ?? importedSkin.scope
  const loopTool = useNativeLoopChain(loopOwner, nativeRigObject ? weightMesh : importedRestMesh?.guide,
    draft.getCommittedScene(), nativeRigObject ? nativeSkinRecord(nativeRigObject)?.settings.source : importedSkin.base,
    rigTask === 'skeleton' && (nativeRigObject ? nativeRigEnabled : importedRigEnabled),
    nativeRigPreview.active || importedSkin.preview.active || draft.isTransactionActive(),
    (source, rootId) => {
      const label = 'Add bone chain from loops'
      const changed = nativeRigObject ? editNativeSkin(source, label) : importedSkin.edit(source, label)
      if (changed) setNativeBoneId(rootId)
      return changed
    }, nativeRigObject ? undefined : buildImportedChain, nativeRigObject ? undefined : IMPORTED_LOOP_PLANAR_DEVIATION)
  const loopPreview = loopTool.preview?.source
  const loopRestSource = loopTool.draft && nativeRigObject ? loopPreview ?? nativeSkin : undefined
  // Native preview and commit share bind matrices; this view-only frame
  // neutralizes the pose so the clicked geometry and guides agree in rest space.
  const loopRestFrame = useMemo(() => nativeRigObject && loopRestSource
    ? withNativeSkin(data, nativeRigObject.id, { ...loopRestSource, morphs: [],
      bones: loopRestSource.bones.map(bone => ({ ...bone, poseDelta: zeroBoneTransform() })) })
    : undefined, [data, nativeRigObject?.id, loopRestSource])
  const uvwWorkspace = workspace === 'uv'
  const uvNodeId = uvwWorkspace ? selectedNode?.id : undefined
  const uvScope = selectedPrimitive?.id ?? (uvNodeId && `${instanceId}:${uvNodeId}`)
  const uvLocal = uvEditTarget?.objectId === uvScope ? uvEditTarget : undefined
  const importedMeshes = uvNodeId ? selectedResource?.inventory?.uvMeshes?.[uvNodeId] : undefined
  const importedMesh = importedMeshes?.find(mesh => mesh.id === uvLocal?.meshId)
    ?? importedMeshes?.find(mesh => mesh.uvSets.length > 0) ?? importedMeshes?.[0]
  // UV inspection follows the active model even with no active UV component.
  // Keep the authoring view's manual isolation and source visibility separate.
  const uvViewportInstanceId = uvwWorkspace && (selectedNativeMesh || selectedShape || selectedNode?.kind === 'Mesh' || importedMesh)
    ? selection?.instanceId : undefined
  const uvViewportNodeId = uvViewportInstanceId ? selection?.nodeId : undefined
  const uvViewportIsolation = useMemo<readonly ModelSelection[]>(() => uvViewportInstanceId && uvViewportNodeId
    ? [{ instanceId: uvViewportInstanceId, nodeId: uvViewportNodeId }] : [], [uvViewportInstanceId, uvViewportNodeId])
  const importedSourceUv = uvNodeId && importedMesh ? instance?.meshUvs?.[uvNodeId]?.[importedMesh.id] : undefined
  const importedUv = useMemo(() => uvNodeId && importedMesh ? selectedResource?.readUvMesh?.(uvNodeId, importedMesh, importedSourceUv) : undefined,
    [selectedResource, uvNodeId, importedMesh, importedSourceUv])
  const uvLayouts = useMemo(() => uvNodeId && !importedUv ? selectedResource?.readUvLayouts?.(uvNodeId) ?? [] : [],
    [selectedResource, uvNodeId, importedUv])
  const uvLayout = uvLayouts.find(layout => layout.name === uvSet) ?? uvLayouts[0]
  const uvGeometry = uvwWorkspace ? selectedPrimitive : undefined
  const uvMesh = useMemo(() => uvGeometry && objectMeshSnapshot(uvGeometry), [uvGeometry])
  const nativeUv = useMemo(() => uvMesh && selectedPrimitive && primitiveUvSource(selectedPrimitive, uvMesh),
    [selectedPrimitive, uvMesh])
  const activeUv = nativeUv ?? importedUv
  const uvChannel = activeUv?.channels.find(channel => channel.id === uvLocal?.channelId) ?? activeUv?.channels[0]
  const restUvGeometry = uvGeometry ? draft.getCommittedScene().layers[0].model3d?.modeling?.objects
    .find(object => object.id === selectedPrimitive?.id) : undefined
  const projectionFaces = useMemo(() => restUvGeometry ? primitiveUvProjectionFaces(objectMeshSnapshot(restUvGeometry))
    : importedUv?.projectionFaces, [restUvGeometry, importedUv])
  const uvDisabled = stale || !!selectedPrimitive?.frozen || !!instance?.frozen
    || !!(selectedNode && instance?.nodes[selectedNode.id]?.frozen) || selections.length !== 1
  const uvSelectionScope = uvwWorkspace && uvScope && uvChannel
    ? JSON.stringify([uvScope, importedMesh?.id, uvChannel.id]) : ''
  const projectionScope = workspace === 'uv' ? uvSelectionScope : ''
  const uvTopology = useMemo(() => {
    if (!uvSelectionScope || !projectionFaces || !uvChannel) return undefined
    return buildUvTopology(projectionFaces, uvChannel, corner => uvCornerPointId(uvChannel, corner))
  }, [uvSelectionScope, projectionFaces, uvChannel])
  const uvSelection = useModelUvSelection(uvSelectionScope, uvTopology)
  const uvAtlasDisplay = useModelUvAtlasDisplay()
  const checkerImage = uvAtlasDisplay.checkerImage, checkerMeshId = importedMesh?.id, checkerChannelId = uvChannel?.id
  const uvChecker = useMemo<ModelUvTexturePreview | undefined>(() => workspace === 'uv' && checkerImage && selection && checkerChannelId
    ? { target: { ...selection, meshId: checkerMeshId }, uvChannelId: checkerChannelId, tile: 'checker', image: checkerImage, revision: 0 }
    : undefined, [workspace, checkerImage, selection, checkerMeshId, checkerChannelId])
  const physicalUv = !!selectedPrimitive || !!instance?.calibration && instance.calibration.revision === instance.revision
  const uvWorld = (source: Model3DData) => selection
    ? primary?.inspector?.uvWorldMatrix?.(source, { ...selection, meshId: importedMesh?.id }, lookup)
    : undefined
  const projection = useModelUvProjection(draft, model, projectionScope, projectionFaces, uvSelection.atlasFaces, uvDisabled || !projectionScope,
    (source, { corners, cuts, pins, join, winding, points, packing, detach }) => {
      if (!uvChannel) throw new Error('Select a UV channel.')
      if (selectedPrimitive && restUvGeometry) {
        return updatePrimitive(source, selectedPrimitive.id, object =>
          projectPrimitiveUv(object, primitiveUvSource(object, objectMeshSnapshot(object)), uvChannel.id, corners, cuts, pins, join, { winding, points, packing, detach }))
      }
      const inventory = selectedResource?.inventory
      if (!uvNodeId || !importedMesh || !inventory || !primary?.inventory) throw new Error('Select an editable imported mesh.')
      const base = withModelContent(source, primary.inventory)
      const content = base.content!
      const next = projectImportedUv(content.instances[instanceId], inventory, uvNodeId, importedMesh.id, uvChannel.id, corners, cuts, pins, join, { winding, points, packing, detach })
      return { ...base, content: { ...content, instances: { ...content.instances, [instanceId]: next } } }
    }, {
      world: uvWorld,
      selectFaces: uvSelection.selectFaces,
      topology: uvTopology, pins: uvChannel?.pins, packing: uvChannel?.packing, physicalUv,
    })
  const localModifierMatrix = useMemo(() => nativeUvGizmo && selectedPrimitive
    ? modelScenePlacementMatrix(data).multiply(modelPlacementMatrix(selectedPrimitive)).toArray() : undefined,
  [nativeUvGizmo?.id, selectedPrimitive, data])
  const modifierUvGizmo: UvGizmoControls | undefined = workspace === 'modeling' && propertiesTab === 'modifiers'
    ? nativeUvGizmo && localModifierMatrix ? { frame: nativeUvGizmo.frame, options: nativeUvGizmo.mapping,
      ownerMatrix: localModifierMatrix, onFrame: stale ? undefined : nativeUvGizmo.update } : importedUvGizmo
    : undefined
  const uvViewportSelection = uvSelectionScope && uvTopology && selection && uvSelection.active
    ? { target: { ...selection, meshId: importedMesh?.id }, topology: uvTopology,
      mode: uvSelection.mode, selected: uvSelection.viewport,
      faceIds: uvComponentFaces(uvTopology, uvSelection.mode, uvSelection.viewport),
      picking: workspace === 'uv' && uvPick && !uvDisabled && !projection.data,
      onPick(ids: readonly string[], mode: SelectionMode) {
        uvSelection.select('viewport', ids, mode)
        if (uvSelection.sync && uvSelection.mode === 'point' && uvChannel && ids[0] && mode !== 'subtract')
          selectUvChannel(uvChannel.id, ids[0])
      } } : undefined
  useEffect(() => { if (workspace !== 'uv') setUvPick(true) }, [workspace])
  const displayedChannel = useMemo(() => {
    if (!projection.data || !uvChannel) return uvChannel
    if (selectedPrimitive) {
      const object = projection.data.modeling?.objects.find(object => object.id === selectedPrimitive.id)
      return object && evaluatePolyObject(object).uv.channels.find(channel => channel.id === uvChannel.id)
    }
    if (!uvNodeId || !importedMesh) return uvChannel
    const next = projection.data.content?.instances[instanceId]?.meshUvs?.[uvNodeId]?.[importedMesh.id]
      ?.channels.find(channel => channel.id === uvChannel.id)
    return next && { ...next, points: { ...uvChannel.points, ...next.points, ...next.corners } }
  }, [projection.data, uvChannel, selectedPrimitive, uvNodeId, importedMesh, instanceId])
  const displayedTopology = useMemo(() => {
    if (!projection.data || !projectionFaces || !displayedChannel) return uvTopology
    return buildUvTopology(projectionFaces, displayedChannel, corner => uvCornerPointId(displayedChannel, corner))
  }, [projection.data, projectionFaces, displayedChannel, uvTopology])
  const [qualityLayer, setQualityLayer] = useState<UvQualityLayer>('off')
  const qualityBasis = draft.getCommittedScene()
  const quality = useModelUvQuality({ scope: projectionScope, basis: qualityBasis, topology: displayedTopology,
    selected: uvSelection.atlasFaces, resolution: projection.frame.aspect, physical: physicalUv, packing: displayedChannel?.packing },
    () => uvWorld(qualityBasis.layers[0].model3d!))
  const qualityColors = useMemo(() => uvQualityColors(quality.state?.report, qualityLayer), [quality.state?.report, qualityLayer])
  const uvPoints = useMemo(() => uvTopology ? Array.from(uvTopology.points.keys()) : Object.keys(uvChannel?.points ?? {}), [uvTopology, uvChannel])
  const uvPointId = uvLocal?.pointId && uvPoints.includes(uvLocal.pointId) ? uvLocal.pointId : uvPoints[0]
  const textureNames = selectedResource?.inventory?.textures
  const firstTexture = textureNames?.findIndex(Boolean) ?? -1
  const selectedTexture = textureNames?.[textureIndex] ? textureIndex : firstTexture >= 0 ? firstTexture : undefined
  const materialInventory = selectedResource?.inventory
  const modelingMaterials = data.modeling?.materials
  const materialSlots = selectedPrimitive ? ['base', ...Object.keys(selectedPrimitive.materialSlots ?? {}).filter(id => id !== 'base')].map(id => {
    const nativeId = selectedPrimitive.materialSlots?.[id]
    const asset = nativeId && modelingMaterials?.[nativeId]
    return { id, materialId: id, name: asset ? asset.name : 'Surface', color: primitiveSlotSurface(data.modeling, selectedPrimitive, id).color }
  })
    : selectedNode && materialInventory ? importedMaterialSlots(materialInventory, instance, selectedNode.id) : []
  const importedSlots = selectedNode && materialInventory?.materialSlots?.[selectedNode.id]
  const uvSlotOptions = importedMesh ? materialSlots.filter(slot =>
    importedSlots?.some(candidate => candidate.id === slot.id && candidate.meshId === importedMesh.id)) : materialSlots
  const slotOptions = uvwWorkspace ? uvSlotOptions : materialSlots
  const activeSlot = slotOptions.find(slot => slot.id === materialId) ?? slotOptions[0]
  const activeMaterial = activeSlot?.materialId
  const materialSlotId = selectedPrimitive && activeSlot ? selectedPrimitive.materialSlots?.[activeSlot.id] : undefined
  const materialContext: OpenModelMaterial | undefined = selectedPrimitive && activeSlot ? materialSlotId
    ? { kind: 'native', id: materialSlotId } : { kind: 'surface', objectId: selectedPrimitive.id }
    : activeMaterial && instance && selectedNode ? { kind: 'imported', instanceId, id: activeMaterial } : undefined
  const materialSourceFor = (owner: string) => {
    const source = inspectorData.content?.instances[owner]
    return source ? lookup(source.assetId) : undefined
  }
  const materialBlocked = stale || creationOwner !== undefined || draft.isTransactionActive()
  /** Apply a catalog/slot operation to committed source, preserving sampled
   * values, UV bindings and the private detail session's single Undo step. */
  const commitMaterialStructure = (label: string, edit: (current: typeof data) => typeof data) => {
    if (materialBlocked || draft.isTransactionActive()) return false
    model.playback.handlePause()
    const before = draft.getCommittedScene()
    model.change(label, scene => {
      const layer = scene.layers[0], original = layer.model3d!
      const current = inspectorData.content && primary?.inventory ? withModelContent(original, primary.inventory) : original
      const next = edit(current)
      return next === current ? scene : { ...scene, layers: [{ ...layer, model3d: retainModelTextureSets(next) }] }
    })
    return draft.getCommittedScene() !== before
  }
  const materialEditor = useMaterialWorkspaceAssignment({ active: workspace === 'material', data: inspectorData,
    context: materialContext, selections, slot: selection && activeSlot ? { ...selection, slotId: activeSlot.id } : undefined,
    inventoryFor: owner => materialSourceFor(owner)?.inventory, blocked: materialBlocked, commit: commitMaterialStructure })
  const materialTarget = materialEditor.target
  // Render follows the selected mesh, even when the graph previously pinned a different catalog entry.
  const renderMaterial = workspace === 'render' && selections.length === 1 && materialContext
    ? modelMaterialTarget(inspectorData, materialContext, owner => materialSourceFor(owner)?.inventory) : undefined
  const materialPreviewSource = materialEditor.material?.kind === 'imported' ? materialSourceFor(materialEditor.material.instanceId) : selectedResource
  const activeImportedSlot = importedSlots?.find(slot => slot.id === activeSlot?.id)
  const materialUvMesh = selectedNode && activeImportedSlot && materialInventory?.uvMeshes?.[selectedNode.id]
    ?.find(mesh => mesh.id === activeImportedSlot.meshId)
  const materialUvChannels = materialUvMesh && selectedNode
    ? importedUvChannels(materialUvMesh, instance?.meshUvs?.[selectedNode.id]?.[materialUvMesh.id]) : []
  /** Retain the exact slot address for texture editing and Material handoff. */
  const textureSlotAssignment = (slotId: string): ModelTextureAssignment | undefined => {
    if (selections.length !== 1) return
    if (selectedPrimitive) return selectedPrimitive.referenceOf ? undefined : { kind: 'primitive', objectId: selectedPrimitive.id, slotId }
    const slot = importedSlots?.find(slot => slot.id === slotId)
    if (instance && selectedNode && slot?.meshId) return { kind: 'imported', instanceId, nodeId: selectedNode.id,
      revision: instance.revision, meshId: slot.meshId, slotId }
  }
  const textureAssignment = (uvwWorkspace || workspace === 'material') && activeSlot ? textureSlotAssignment(activeSlot.id) : undefined
  const textureChannels: readonly ModelUvChannel[] = textureAssignment?.kind === 'primitive' && selectedPrimitive
    ? nativeUv?.channels ?? evaluatePolyObject(selectedPrimitive).uv.channels ?? [{ id: DEFAULT_PRIMITIVE_UV_ID, name: 'UV0', set: 0, points: {} }] : materialUvChannels
  const textureSet = textureAssignment && modelTextureSet(inspectorData, textureAssignment)
  const projectTextures = useMemo(() => draft.scene.assets.filter(asset => asset.type === 'image'), [draft.scene.assets])
  const showTextureSet = workspace === 'uv' && textureDisplay === 'set' && !!textureSet
  const textureUvChannel = textureChannels.find(channel => channel.id === textureSet?.uvChannelId)
  const textureTiles = textureSet ? modelTextureTileSizes(textureSet, textureUvChannel) : { [BASE_UV_TILE]: [1024, 1024] as UvPoint }
  const textureTile = Object.hasOwn(textureTiles, uvViewTile) ? uvViewTile : BASE_UV_TILE
  const textureTileIds = Object.keys(textureTiles).map(Number)
  const textureLayer = textureSet?.layers?.find(layer => layer.id === textureLayerId && layer.port === texturePort)
  const editingTextureMask = !!textureLayer?.mask && textureLayer.id === textureMaskEditId
  const surfaceTarget: ModelTextureSurfaceTarget | undefined = textureUvChannel && textureAssignment
    ? textureAssignment.kind === 'imported'
      ? { ...textureAssignment, uvSet: textureUvChannel.set }
      : { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: textureAssignment.objectId, slotId: textureAssignment.slotId, uvSet: textureUvChannel.set }
    : undefined
  const bakeScope = surfaceTarget ? JSON.stringify(surfaceTarget) : ''
  const activeBakePreview = showTextureSet && bakePreview?.scope === bakeScope
    && bakePreview.tile === textureTile && bakePreview.basis === inspectorData && bakePreview.lookup === lookup ? bakePreview : undefined
  const reprojectPort = texturePort === 'map' || texturePort === 'normalMap' ? texturePort : undefined
  const activeReprojection = showTextureSet && reprojection?.scope === bakeScope && reprojection.port === reprojectPort
    && reprojection.basis === inspectorData && reprojection.media === lookup && textureTile === BASE_UV_TILE ? reprojection : undefined
  const savedReprojection = textureTile === BASE_UV_TILE && textureSet?.reprojections?.find(record => record.port === reprojectPort)
  const usesFaceIds = usesTextureFaceIds(textureSet?.layers)
  const captureFaceIds = workspace === 'uv' && !!(textureLayer?.mask || polygonFillMode) || usesFaceIds
  const faceScope = surfaceTarget && captureFaceIds ? JSON.stringify(surfaceTarget) : ''
  useEffect(() => {
    if (!faceScope || !surfaceTarget || !primary?.inspector?.textureFaceIds) return
    let domain: TextureFaceIdDomain | undefined
    try { domain = primary.inspector.textureFaceIds(data, surfaceTarget, lookup) } catch { /* Unsupported domains remain unavailable in the mask picker. */ }
    setTextureFaces({ scope: faceScope, source: data, domain })
  }, [faceScope, primary, data, lookup])
  const faceIds = textureFaces?.source === data && textureFaces.scope === faceScope ? textureFaces.domain : undefined
  const rawStack = workspace === 'material' && materialEditor.followSlot && textureSet && textureUvChannel && lookup.imageForAsset
    ? bindModelTextureStack(textureSet, textureChannels, lookup.imageForAsset) : undefined
  const materialStack = rawStack && faceIds ? { ...rawStack,
    faces: { key: faceScope, topology: faceIds.topology, read: () => faceIds } } : rawStack

  const showPaintPreview = showTextureSet && (textureTile !== BASE_UV_TILE || textureSet?.layers?.some(layer => layer.port === texturePort))
  const textureBrush: TextureBrush = { ...brushSettings,
    value: editingTextureMask ? maskBrushValue
      : brushValues[texturePort] ?? (texturePort === 'map' ? '#ff9a58' : defaultTextureLayerValue(texturePort)) }
  const selectedBake = (texturePort === 'normalMap' || texturePort === 'aoMap')
    && textureSet?.[MESH_BAKE_FIELDS[texturePort]]?.find(bake => bake.tile === textureTile)
  const linkedTexture = showTextureSet && projectTextures.find(asset => asset.id === (savedReprojection ? savedReprojection.assetId : selectedBake
    ? selectedBake.assetId : textureTile === BASE_UV_TILE ? modelTextureInputImage(textureSet!, texturePort) : undefined))
  const linkedTextureElement = linkedTexture && assets.get(linkedTexture.id)
  const linkedPreview = useMemo(() => showTextureSet ? {
    name: linkedTexture ? linkedTexture.name : undefined,
    image: linkedTextureElement instanceof HTMLImageElement ? linkedTextureElement : undefined,
  } : undefined, [showTextureSet, linkedTexture, linkedTextureElement])
  const materialUvMaps = materialTarget && evaluateMaterialTextureGraph(materialTarget.surface.graph, undefined,
    port => modelTextureStackHasOutput(materialStack, port),
    () => modelExplicitBaseColorReady(materialStack, true)).output
  const materialUvFields = materialEditor.followSlot && materialUvChannels.length && materialTarget && selectedNode && activeImportedSlot
    ? MODEL_TEXTURE_INPUTS.flatMap(([id, label]) => {
      const map = materialUvMaps?.[id]
      const image = materialTarget.surface[id] ?? -1
      return map && materialTextureUsesLayerStack(map) ? [] : map || image >= 0 ? [{ id, label, value: instance?.materialUvBindings?.[selectedNode.id]?.[activeImportedSlot.id]?.[id] ?? '' }] : []
    }) : []
  const rigNodes = selectedResource?.inventory?.nodes ?? []
  const selectedJoint = selectedNode?.kind === 'Bone' ? selectedNode : undefined
  const rigRevision = selectedResource?.inventory?.revision
  const activeRigPreview = rigTask === 'pose' && rigPreview?.instanceId === instanceId && rigPreview.revision === rigRevision ? rigPreview : undefined
  const rigTargets = useMemo(() => {
    if (rigTask !== 'skeleton') return new Set<string>()
    const targets = new Set(modelChannels(inspectorData))
    const prefix = `layers.${content.owner.id}.`
    for (const timeline of draft.scene.timelines) for (const track of timeline.tracks) if (track.target.startsWith(prefix)) targets.delete(track.target.slice(prefix.length))
    return targets
  }, [rigTask, inspectorData, draft.scene.timelines, content.owner.id])
  useEffect(() => {
    if (!editSelection) return
    const object = data.modeling?.objects.find(value => value.id === editSelection.objectId)
    if (!object || stale || workspace !== 'modeling' || object.visible === false || object.frozen === true
      || topologyFingerprint(objectMeshSnapshot(object)) !== editSelection.sourceFingerprint
      || isolatedKeySet && !isolatedKeySet.has(modelSelectionKey({ instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: object.id }))
      || selections.length !== 1 || selection?.instanceId !== PRIMITIVE_SELECTION_INSTANCE || selection.nodeId !== object.id)
      setEditSelection(null)
  }, [data, editSelection?.objectId, selection?.instanceId, selection?.nodeId, selections.length, isolatedKeySet, workspace, stale])
  useEffect(() => {
    if (!selection || !primary?.inspector) { setWorldMeasurement(null); return }
    try { setWorldMeasurement({ source: data, key: modelSelectionKey(selection), value: primary.inspector.measure(data, selection, { camera: initialCamera, showGrid: false }, lookup) }) }
    catch { setWorldMeasurement(null) }
  }, [primary, data, selection?.instanceId, selection?.nodeId, initialCamera, lookup])
  useEffect(() => { for (const asset of demanded) { const inventory = lookup(asset.id)?.inventory; if (inventory) content.registerInventory(asset.id, inventory) } }, [content, demanded, assets, lookup])
  useEffect(() => {
    const available = new Set<string>()
    for (const object of data.modeling?.objects ?? []) available.add(modelSelectionKey({ instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: object.id }))
    for (const object of data.shapes?.objects ?? []) available.add(modelSelectionKey({ instanceId: SHAPE_SELECTION_INSTANCE, nodeId: object.id }))
    for (const object of data.sceneObjects?.objects ?? []) available.add(modelSelectionKey({ instanceId: SCENE_OBJECT_SELECTION_INSTANCE, nodeId: object.id }))
    for (const [instanceId, instance] of Object.entries(data.content?.instances ?? {})) {
      if (instanceId !== 'primary' || !primary?.isExplicitEmptyScene) available.add(modelSelectionKey({ instanceId, nodeId: MODEL_INSTANCE_NODE_ID }))
      for (const nodeId of Object.keys(instance.nodes)) available.add(modelSelectionKey({ instanceId, nodeId }))
    }
    if (!data.content && primary?.inventory && !primary.isExplicitEmptyScene) {
      available.add(modelSelectionKey({ instanceId: 'primary', nodeId: MODEL_INSTANCE_NODE_ID }))
      for (const node of primary.inventory.nodes) available.add(modelSelectionKey({ instanceId: 'primary', nodeId: node.id }))
    }
    setSelected(current => retainLayerSelection(current, available))
    setIsolatedKeys(current => {
      if (!current) return current
      const retained = current.filter(key => available.has(key))
      return retained.length === current.length ? current : retained.length ? retained : undefined
    })
  }, [data, primary])
  const change = (model3d: typeof data) => model.updateLayer({ ...model.previewLayer, model3d: retainModelTextureSets(model3d) })
  /** Read the committed pose, never bake the sampled playhead into weights. */
  const editSkinRange=(edit:WeightEdit)=>{
    const inventory=selectedResource?.inventory,base=primary?.inventory
    if(!inventory||!base||stale||draft.isTransactionActive())return
    model.playback.handlePause()
    model.change('Edit imported skin weights',scene=>{
      const layer=scene.layers[0]
      if(layer.model3d!==duplicationData)throw Error('Select the model again before editing its weights.')
      const model3d=editImportedWeights(withModelContent(layer.model3d,base),instanceId,inventory,edit)
      return {...scene,layers:[{...layer,model3d},...scene.layers.slice(1)]}
    })
  }
  /** Publish only the selected imported UV stack, keeping sampled transforms
   * and unrelated instances outside the command's source changes. */
  const applyImportedUvMaps = (before: Model3DData, after: Model3DData) => {
    if (before !== inspectorData || !primary?.inventory || stale || draft.isTransactionActive()) return
    const meshUvs = after.content?.instances[instanceId]?.meshUvs
    const committed = draft.getCommittedScene()
    model.change('Edit imported UVW Map', scene => {
      if (scene !== committed) throw new Error('The imported mesh changed. Open its UVW Map again.')
      const layer = scene.layers[0], model3d = withModelContent(layer.model3d!, primary.inventory!)
      const content = model3d.content!, current = content.instances[instanceId]
      if (!current || current.revision !== instance?.revision) throw new Error('The imported asset revision changed.')
      if (current.frozen || selectedNode && current.nodes[selectedNode.id]?.frozen)
        throw new Error('Unfreeze the imported mesh before editing its UVW Map.')
      return { ...scene, layers: [{ ...layer, model3d: { ...model3d, content: { ...content,
        instances: { ...content.instances, [instanceId]: { ...current, meshUvs } },
      } } }] }
    })
  }
  /** Save only the selected instance's IK setting, without committing sampled
   * channels or creating keys. The private draft provides validation and Undo. */
  const editRigIk = (settings: ModelIkSettings | null) => {
    const inventory = selectedResource?.inventory
    if (stale || !inventory || !primary?.inventory || draft.isTransactionActive()) return
    const primaryInventory = primary.inventory
    model.playback.handlePause()
    model.change(settings ? 'Save 3D IK' : 'Remove 3D IK', scene => {
      const layer = scene.layers[0]
      const base = withModelContent(layer.model3d!, primaryInventory)
      const next = withModelIk(base, instanceId, inventory, settings)
      return next === layer.model3d ? scene : { ...scene, layers: [{ ...layer, model3d: next }],
        timelines: settings ? scene.timelines : removeModelIkTracks(scene.timelines, instanceId) }
    })
  }
  /** Validate a test mapping against the same revision and ownership as Save. */
  const testFace = (settings: ModelFaceSettings) => {
    const inventory = selectedResource?.inventory
    if (!inventory || stale) return
    if (hasFaceBinding(settings)) withModelFace(inspectorData, instanceId, inventory, settings)
    if (modelFaceJointIds(settings).some(id => instance?.jointRotations?.[id]))
      throw new Error('Clear the local joint offset before binding this bone to Face Rig.')
    const ik = activeRigPreview?.ik
    if (ik) {
      const middle = inventory.nodes.find(node => node.id === ik.tipId)?.parentId
      const root = ik.chainLength === 2 ? inventory.nodes.find(node => node.id === middle)?.parentId : middle
      if (modelFaceJointIds(settings).some(id => id === middle || id === root))
        throw new Error('Turn off Preview IK to bind one of its rotating joints.')
    }
    setRigPreview(current => ({
      ...(current?.instanceId === instanceId && current.revision === inventory.revision
        ? current : { instanceId, revision: inventory.revision, rotations: {}, morphWeights: {} }),
      face: settings,
    }))
  }
  /** Commit only the portable controls, retaining the unsampled model draft. */
  const editFace = (settings: ModelFaceSettings | null) => {
    const inventory = selectedResource?.inventory
    if (stale || !inventory || !primary?.inventory || draft.isTransactionActive()) return
    const primaryInventory = primary.inventory
    model.playback.handlePause()
    const basis = draft.getCommittedScene(), layer = basis.layers[0]
    try {
      const base = withModelContent(layer.model3d!, primaryInventory)
      const authored = base.content?.instances[instanceId]?.face
      const values = settings && { ...settings.values }
      const driven = modelWireTargetPaths(base)
      const retained = new Set(boundModelFaceChannels(settings ?? undefined))
      if (authored) for (const channel of boundModelFaceChannels(authored)) {
        const target = `layers.${layer.id}.${modelFaceValuePath(instanceId, channel)}`
        const path = modelFaceValuePath(instanceId,channel)
        const keyed = basis.timelines.some(clip => clip.tracks.some(track => track.target === target))
        if (!retained.has(channel) && (keyed || base.wires?.connections.some(w=>w.source===path || w.target===path)))
          throw Error('Remove the connected wires and keys before detaching this face channel.')
        if (values && (keyed || driven.has(path))) values[channel] = authored.values[channel]
      }
      const next = withModelFace(base, instanceId, inventory, settings && values ? { ...settings, values } : null)
      if (next === base) return
      model.change(settings ? 'Save face rig' : 'Remove face rig', scene =>
        ({ ...scene, layers: [{ ...scene.layers[0], model3d: next }] }))
      const saved = draft.getCommittedScene().layers[0].model3d?.content?.instances[instanceId]?.face
      if (saved === next.content?.instances[instanceId]?.face) setRigPreview(current =>
        current?.instanceId === instanceId && current.revision === inventory.revision ? { ...current, face: undefined } : current)
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Save/read a named revision-bound pose or apply its explicit local
   * controls. One commit enters draft history, including every pose key. */
  const editCharacterPose = (action: 'capture' | 'apply' | 'save' | 'remove', saved?: SavedModelCharacterPose, name?: string, mask?: FaceKey[], weight = 1) => {
    if (!instance || stale || !primary?.inventory || !selectedResource?.inventory || draft.isTransactionActive()) return
    model.playback.handlePause()
    const basis = draft.getCommittedScene(), timeMs = model.playback.currentTimeMs
    try {
      const sourcePose = saved ?? (action === 'remove' ? undefined : captureModelCharacterPose(instance, activeRigPreview, selectedJoint?.id))
      const captured = mask && sourcePose
        ? maskedFacePose(instance, sourcePose, mask, weight, modelWireTargetPaths(data), instanceId)
        : sourcePose
      if (!captured || !Object.keys(captured.joints).length && !Object.keys(captured.face).length)
        throw new Error('Select a joint or map face controls to capture a pose.')
      const entry = action === 'save' && name ? { ...captured, name, id: `pose_${crypto.randomUUID()}`, revision: instance.revision } : undefined
      const animationClipId = workspace === 'animation' ? model.timeline?.id : undefined
      model.change(action === 'save' ? 'Save named 3D pose' : action === 'remove' ? 'Remove named 3D pose'
        : animationClipId ? 'Set 3D pose keys' : 'Apply 3D pose', scene => {
        const layer = scene.layers[0]
        const model3d = withModelContent(layer.model3d!, primary.inventory!)
        const prepared = model3d === layer.model3d ? scene : { ...scene, layers: [{ ...layer, model3d }] }
        if (entry || action === 'remove') return editModelPoseInstance(prepared, instanceId, current => ({ ...current,
          poseLibrary: entry ? [...current.poseLibrary ?? [], entry] : current.poseLibrary?.filter(pose => pose.id !== saved?.id),
        }))
        return applyModelPoseAtTime(prepared, instanceId, captured, animationClipId, timeMs)
      })
      if (draft.getCommittedScene() !== basis && (action === 'capture' || action === 'apply')) setRigPreview(undefined)
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const characterReady = !!instance && !!primary?.inventory && (!!instance.face || rigNodes.some(node => node.kind === 'Bone' || !!node.morphTargets?.length))
  /** Send the editable driver source to the same draft that owns IK and pose.
   * Readouts and FK inspection values remain outside the authored snapshot. */
  const changePoseDriver = (next: ModelPoseDriver | undefined) => {
    const baseInventory = primary?.inventory, inventory = selectedResource?.inventory
    if (!instance || stale || !baseInventory || !inventory || draft.isTransactionActive()) return
    const basis = draft.getCommittedScene()
    model.playback.handlePause()
    model.change(next ? 'Edit taught pose driver' : 'Remove taught pose driver', scene => {
      const layer = scene.layers[0]
      const model3d = withModelContent(layer.model3d!, baseInventory)
      const prepared = model3d === layer.model3d ? scene : { ...scene, layers: [{ ...layer, model3d }] }
      return editModelPoseDriver(prepared, instanceId, next, inventory)
    })
    if (next && authoredDriver && next.samples !== authoredDriver.samples && draft.getCommittedScene() !== basis) setRigPreview(undefined)
  }
  /** Capture the selected bone's local FK offset independently of the driver
   * result. An explicit FK test overrides that output in the viewport. */
  const captureDriverJoint = (id: string) => {
    if (!instance || !canOffsetModelJoint(instance, id) || !rigNodes.some(node => node.id === id && node.kind === 'Bone')) return undefined
    const base = instance.jointRotations?.[id] ?? IDENTITY_QUATERNION
    const delta = activeRigPreview?.rotations[id]
    return delta ? multiplyUnitRotations(base, xyzDegreeRotation(delta)) : base
  }
  /** Read the committed character with its complete private clips. The package
   * job can outlive a render, so check both draft and parent source before save. */
  const readCharacterSource = (surfaceOnly = false) => {
    if (!instance || !primary?.inventory || draft.isTransactionActive()) throw new Error('Wait for the character draft before exporting.')
    const basis = draft.getCommittedScene()
    const owner = withModelContent(content.model(basis), primary.inventory)
    // The rest picker needs no incoming scene wires. Packaging still
    // checks all dependencies and preserves their original ownership.
    const isolated = surfaceOnly ? {...owner,wires:undefined} : owner
    return { source: projectCharacterScene(isolated, basis, instanceId), current: () =>
      basis === draft.getCommittedScene() && !draft.isTransactionActive() && main.getRevision() === session.revision && !session.document.aborted }
  }
  const textureDisabled = stale || selections.length !== 1 || !!selectedPrimitive?.frozen || !!instance?.frozen
    || !!(selectedNode && instance?.nodes[selectedNode.id]?.frozen)
  /** Commit one assignment-scoped texture source edit to the private draft. */
  const textureBasis = draft.getCommittedScene()
  const editTextureSet = (next?: ModelTextureSet, label?: string) => {
    if (!textureAssignment || textureDisabled || draft.isTransactionActive()) return
    try {
      model.change(label ?? (next ? textureSet ? 'Edit Texture Set' : 'Create Texture Set' : 'Remove Texture Set'), scene => {
        const layer = scene.layers[0], base = layer.model3d!
        const source = textureAssignment.kind === 'imported' && primary?.inventory ? withModelContent(base, primary.inventory) : base
        const assigned = writeModelTextureSet(source, textureAssignment, next)
        if (next && textureAssignment.kind === 'imported' && materialInventory) assertTextureSetInventory(assigned, next, materialInventory)
        const image = explicitModelBaseColorImage(next)
        let model3d = image && image !== explicitModelBaseColorImage(textureSet)
          ? linkModelBaseColorImage(assigned, textureAssignment, materialInventory) : assigned
        for (const [port] of MODEL_TEXTURE_INPUTS) {
          if (port !== 'map' && next?.images[port] && next.images[port] !== textureSet?.images[port])
            model3d = linkModelTextureInput(model3d, textureAssignment, port, materialInventory)
        }
        return { ...scene, layers: [{ ...layer, model3d }] }
      })
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Material and viewport drops share the same assignment command. Resolve
   * imported media against the addressed instance, independent of selection. */
  const setAssignmentBaseColor = (target: ModelTextureAssignment, asset?: Asset) => {
    if (stale || draft.isTransactionActive() || projection.data || !primary?.inventory) return
    try {
      session.assertCurrent(main.getRevision(), main.getDocumentSignal(), main.isTransactionActive())
      const basis = draft.getCommittedScene()
      const owner = basis.layers[0].model3d!
      const data = target.kind === 'imported' ? withModelContent(owner, primary.inventory) : owner
      const instance = target.kind === 'imported' ? data.content?.instances[target.instanceId] : undefined
      const object = target.kind === 'primitive' ? data.modeling?.objects.find(object => object.id === target.objectId) : undefined
      if (object?.frozen || (instance && target.kind === 'imported' && (instance.frozen || instance.nodes[target.nodeId]?.frozen)))
        throw new Error('This texture target is frozen.')
      const inventory = instance && lookup(instance.assetId)?.inventory
      const uvScope = target.kind === 'primitive' ? target.objectId : `${target.instanceId}:${target.nodeId}`
      const preferred = uvEditTarget?.objectId === uvScope && (target.kind === 'primitive' || uvEditTarget.meshId === target.meshId)
        ? uvEditTarget.channelId : undefined
      const assigned = assignModelBaseColor(data, target, asset, inventory, preferred)
      const next = asset ? linkModelBaseColorImage(assigned, target, inventory) : assigned
      if (next === data) return
      draft.dispatchCommand(modelClipCommand(content, asset ? 'Assign Base Color image' : 'Remove Base Color image', scene => ({
        ...scene, layers: [{ ...scene.layers[0], model3d: next }],
        assets: retainDraftTextureAssets(next, asset && !scene.assets.some(image => image.id === asset.id)
          ? [...scene.assets, asset] : scene.assets, content.initial.assets),
      })))
      const slotOwner = target.kind === 'primitive' ? { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: target.objectId }
        : { instanceId: target.instanceId, nodeId: target.nodeId }
      setMaterialId(target.slotId, slotOwner)
      select(slotOwner)
      setTextureDisplay('set')
      model.setError(null)
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Start linked texture previews from the current viewport without editing its camera. */
  const texturePreviewCamera = (): ModelViewCamera => {
    return activeViewportView.current ?? initialCamera
  }
  /** Hand the painter to the desktop Texture Edit shell. The 3D source and
   * original workspace stay in this mounted owner until the painter returns. */
  const enterLinkedTextureView = (editor: React.ReactElement) => {
    textureReturnWorkspace.current = workspace
    model.playback.handlePause()
    setLinkedTextureEditor(editor)
    if (onLinkedTextureChange) { onLinkedTextureChange(editor); return }
    setPanelRequest(undefined)
    setWorkspace('uv')
  }
  const closeLinkedTextureView = () => {
    const origin = textureReturnWorkspace.current ?? 'uv'
    textureReturnWorkspace.current = undefined
    setLinkedTextureEditor(undefined)
    onLinkedTextureChange?.()
    setWorkspace(origin)
    const item = modelWorkspaces.find(view => view.id === origin)
    if (item && 'shortcut' in item) setWorkspaceShortcut({ key: item.shortcut })
  }
  /** Project the original atlas selection using the linked preview's own camera. */
  const linkedTextureSelection = (): React.ComponentProps<typeof ModelLinkedTextureEditor>['preview']['selection'] => {
    if (!uvViewportSelection || !uvSelection.atlasFaces.size || !primary?.inspector?.projectUvFaces) return
    const value = { ...uvViewportSelection, selected: uvSelection.atlas, faceIds: uvSelection.atlasFaces, picking: false }
    const faceIds = Array.from(value.faceIds)
    return { value, project: (width, height, camera) => primary.inspector!.projectUvFaces!(inspectorData, value.target, faceIds,
      width, height, { camera, showGrid: false, isolated: [value.target] }, lookup) }
  }
  /** Open one exact slot against the committed private draft. The paint
   * surface and 3D preview remain local until the renderer finishes the PNG. */
  const openTextureEditor = () => {
    if (!textureSet || !surfaceTarget || !primary || paintingTexture || textureDisabled || draft.isTransactionActive()) return false
    const name = activeObject ?? session.layer.name
    try {
      const domain = primary.inspector?.textureFaceIds?.(inspectorData, surfaceTarget, lookup, { allowPartial: true })
      if (!domain?.triangles.length) throw new Error('The selected material slot has no readable UV faces.')
      const basis = draft.getCommittedScene()
      const seed = basis.assets.find(asset => asset.id === modelTextureInputImage(textureSet, 'map'))
      const assertTextureTarget=()=>{
        session.assertCurrent(main.getRevision(), main.getDocumentSignal(), main.isTransactionActive())
        if (draft.getCommittedScene() !== basis || draft.isTransactionActive()) throw new Error('The Texture Set changed while painting. Reopen the current slot.')
      }
      const options: React.ComponentProps<typeof ModelTextureDocumentEditor>['options'] = {
        name, set: textureSet, data: inspectorData, camera: texturePreviewCamera(), lookup, resource: primary,
        assets: basis.assets, seed, uvGuide: textureDocumentUvGuide(domain), partialGuide: domain.partial, selection: linkedTextureSelection(),
        assertCurrent: assertTextureTarget,
        onApply: (document, dependencies, url, bytes) => {
          assertTextureTarget()
          const copy = makeApplyImageDocumentCmd(basis, { ...document, id: imageId() }, dependencies, url, bytes)
          draft.dispatchCommand(modelClipCommand(content, 'Apply Base Color texture copy', scene => {
            const withImage = copy.command.execute(scene)
            const layer = scene.layers[0], base = layer.model3d!
            const source = textureSet.assignment.kind === 'imported' && primary.inventory ? withModelContent(base, primary.inventory) : base
            const asset = withImage.assets.find(image => image.id === copy.assetId)
            if (!asset) throw new Error('Could not resolve the published Base Color document.')
            const next = withModelBaseColorImage(textureSet, asset)
            const assigned = writeModelTextureSet(source, textureSet.assignment, next)
            const model3d = linkModelBaseColorImage(assigned, textureSet.assignment, materialInventory)
            return { ...withImage, layers: [{ ...layer, model3d }],
              assets: retainDraftTextureAssets(model3d, withImage.assets, content.initial.assets) }
          }))
          model.setError(null)
          setTextureDisplay('set')
        },
      }
      enterLinkedTextureView(<ModelTextureDocumentEditor options={options} onClose={closeLinkedTextureView} />)
      return true
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)); return false }
  }
  /** Publish the generated project image and destination binding together.
   * The original Texture Set channel and its editable layers stay available. */
  const applyReprojection = () => {
    const view = activeReprojection
    if (!view || !textureSet || view.result.overlaps || textureDisabled || draft.isTransactionActive()) return
    try {
      session.assertCurrent(main.getRevision(), main.getDocumentSignal(), main.isTransactionActive())
      const asset = createMeshBakeAsset('reproject', view.result.pixels, view.width, view.height,
        `${activeObject ?? 'Mesh'}-reprojected-${view.port === 'map' ? 'color' : 'normal'}`)
      const record: TextureReprojectionRecord = {
        assetId: asset.id, port: view.port, size: [view.width, view.height],
        sourceUvChannelId: view.source.id, targetUvChannelId: view.target.id, sourceKey: view.sourceKey, targetKey: view.targetKey, mip: view.result.mip,
      }
      model.change('Apply texture reprojection', scene => {
        if (scene !== textureBasis) throw new Error('The mesh or texture changed. Preview reprojection again.')
        const layer = scene.layers[0]
        const source = textureSet.assignment.kind === 'imported' && primary?.inventory
          ? withModelContent(layer.model3d!, primary.inventory) : layer.model3d!
        const next = { ...textureSet, reprojections: [...(textureSet.reprojections ?? []).filter(item => item.port !== view.port), record] }
        const model3d = writeModelTextureSet(source, next.assignment, next)
        return { ...scene, layers: [{ ...layer, model3d }],
          assets: retainDraftTextureAssets(model3d, [...scene.assets, asset], content.initial.assets) }
      })
      setReprojection(undefined)
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Commit the generated pixels and their tile association atomically. A
   * bake uses the exact scene/selection which owned the completed worker. */
  const changeMeshBake = (port: MeshBakePort, remove = false, output?: AppliedMeshBake) => {
    if (!textureSet || !textureAssignment || !textureUvChannel || textureDisabled || draft.isTransactionActive()
      || textureBasis !== draft.getCommittedScene()) return
    const view = activeBakePreview
    const mode = port === 'aoMap' ? 'ao' : 'normal'
    const label = mode === 'ao' ? 'AO' : 'normal'
    if (!remove && (!view?.targetKey || !output?.counts.hit || mode === 'ao' && view.aoRadius === undefined)) return
    try {
      const asset = remove ? undefined : output?.asset
      const record: MeshBakeRecordBase | undefined = asset && output && view?.targetKey ? {
        tile: view.tile, assetId: asset.id, uvChannelId: textureUvChannel.id, targetKey: view.targetKey,
        size: [output.width, output.height], sourceName: view.sourceName.slice(0, 160),
        outward: view.outward, inward: view.inward, counts: output.counts,
      } : undefined
      model.change(`${remove ? 'Remove' : 'Apply'} baked ${label}`, scene => {
        if (scene !== textureBasis) throw new Error('Bake inputs changed. Preview the mesh map again.')
        const layer = scene.layers[0], base = layer.model3d!
        const source = textureAssignment.kind === 'imported' && primary?.inventory ? withModelContent(base, primary.inventory) : base
        const field = MESH_BAKE_FIELDS[port]
        const records = (textureSet[field] ?? []).filter(item => item.tile !== textureTile)
        const nextRecord = !record ? undefined : mode === 'ao'
          ? { ...record, profile: 'hemisphere-ao-v1' as const, radius: view!.aoRadius! }
          : { ...record, profile: 'mikk-gltf-v1' as const }
        const updated = nextRecord ? [...records, nextRecord] : records
        const next = { ...textureSet, [field]: updated.length ? updated : undefined }
        const model3d = writeModelTextureSet(source, textureAssignment, next)
        if (textureAssignment.kind === 'imported' && materialInventory) assertTextureSetInventory(model3d, next, materialInventory)
        const assets = retainDraftTextureAssets(model3d, asset ? [...scene.assets, asset] : scene.assets, content.initial.assets)
        return { ...scene, assets, layers: [{ ...layer, model3d }] }
      })
      setBakePreview(undefined)
      if (!remove) setTexturePort(port)
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Restore or change view-local brush settings without rewriting old strokes. */
  const updateTextureBrush = ({ value, ...settings }: TextureBrush) => {
    setBrushSettings(settings)
    if (editingTextureMask && typeof value === 'number') setMaskBrushValue(value)
    else setBrushValues(current => ({ ...current, [texturePort]: value }))
  }
  const faceMask = editingTextureMask && textureLayer?.mask?.source.kind === 'faceIds' ? textureLayer.mask : undefined
  const activePaintLayer = !textureDisabled && textureLayer && (editingTextureMask
    ? textureLayer.mask?.source.kind === 'paint'
    : textureLayer.kind === 'paint' && textureLayer.enabled && textureLayer.opacity > 0) ? textureLayer : undefined
  const texturePaintOwner = activePaintLayer && `${activePaintLayer.id}:${editingTextureMask ? 'mask' : 'color'}`
  /** Commit a color or mask stroke to the exact source snapshot that started it. */
  const commitTextureStroke = (stroke: TexturePaintMark) => {
    if (!textureSet || !activePaintLayer || textureBasis !== draft.getCommittedScene()) return
    const mask = activePaintLayer.mask
    const next = editingTextureMask && mask?.source.kind === 'paint'
      ? { ...activePaintLayer, mask: { ...mask, source: { ...mask.source, strokes: [...mask.source.strokes, stroke] } } }
      : !editingTextureMask && activePaintLayer.kind === 'paint'
        ? { ...activePaintLayer, strokes: [...activePaintLayer.strokes, stroke] } : undefined
    if (!next) return
    const layers = textureSet.layers!.map(layer => layer === activePaintLayer ? next : layer)
    if (stroke.projection === 'polygon-fill') {
      editTextureSet({ ...textureSet, layers }, editingTextureMask ? 'Fill Texture Mask Polygons' : 'Fill Texture Polygons')
      return
    }
    editTextureSet({ ...textureSet, layers }, `${stroke.operation === 'erase' ? 'Erase' : 'Paint'} Texture ${editingTextureMask ? 'Mask' : 'Stroke'}`)
  }
  /** Use the same authored UV component topology as the UV workspace. The
   * picked slot supplies the triangle scope and exact evaluated coordinates. */
  const polygonFillTopology = () => {
    if (selectedPrimitive && textureUvChannel) {
      const mesh = objectMeshSnapshot(selectedPrimitive)
      const channel = primitiveUvSource(selectedPrimitive, mesh).channels.find(item => item.id === textureUvChannel.id)
      if (channel) return buildUvTopology(primitiveUvProjectionFaces(mesh), channel, corner => uvCornerPointId(channel, corner))
    }
    if (selectedNode && materialUvMesh && textureUvChannel) {
      const source = selectedResource?.readUvMesh?.(selectedNode.id, materialUvMesh, instance?.meshUvs?.[selectedNode.id]?.[materialUvMesh.id])
      const channel = source?.channels.find(item => item.id === textureUvChannel.id)
      if (source?.projectionFaces && channel) return buildUvTopology(source.projectionFaces, channel, corner => uvCornerPointId(channel, corner))
    }
    return undefined
  }
  const textureFacePick = showTextureSet && textureSet && textureLayer && surfaceTarget && faceIds && !textureDisabled
    ? faceMask?.source.kind === 'faceIds' ? {
      target: surfaceTarget,
      onPick(hit: TextureFaceHit, mode: SelectionMode) {
        if (faceMask.source.kind !== 'faceIds' || textureBasis !== draft.getCommittedScene()) return
        const old = faceMask.source.topology === faceIds.topology ? faceMask.source.ids : []
        const ids = Array.from(combineLayerSelection(createLayerSelection(old), [hit.id], mode).selectedIds)
        editTextureSet({ ...textureSet, layers: textureSet.layers!.map(layer => layer.id === textureLayer.id
          ? { ...layer, mask: { ...faceMask, source: { kind: 'faceIds', ids, topology: faceIds.topology } } } : layer) }, 'Select Texture Mask Faces')
      },
    } : polygonFillMode && activePaintLayer ? {
      target: surfaceTarget,
      onPick(hit: TextureFaceHit) {
        try {
          const topology = polygonFillMode === 'mesh' || polygonFillMode === 'island' ? polygonFillTopology() : undefined
          const fill = planTexturePolygonFill(faceIds, hit, polygonFillMode, topology, textureTileIds, textureBrush)
          if (fill) commitTextureStroke(fill)
          else if (textureBrush.opacity > 0) model.setError('The selected faces have no usable UV area on the registered tiles.')
        } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
      },
    } : undefined : undefined
  const groups = session.adapter.groups(model.previewLayer).filter(group => {
    if (workspace === 'modeling') return false
    if (workspace === 'animation') return false
    return workspace === 'render' && group.title === '3D Lighting'
  })
  const addAssets = draft.scene.assets.filter(asset => asset.type === 'model3d' && !lookup(asset.id)?.isExplicitEmptyScene)
    .map(asset => ({ id: asset.id, name: asset.name, ready: !!lookup(asset.id)?.inventory }))
  const visibleTargets = selectableModelObjects(data, primary, lookup, isolatedKeySet)
  const visibilityFor = (target: ModelSelection): ModelTreeVisibility | undefined => {
    if (target.instanceId === SCENE_OBJECT_SELECTION_INSTANCE) {
      const object = data.sceneObjects?.objects.find(item => item.id === target.nodeId)
      return object && { kind: object.kind, instanceId: target.instanceId, nodeId: object.id,
        visible: object.visible !== false, frozen: object.frozen === true, renderable: object.renderable !== false }
    }
    if (target.instanceId === SHAPE_SELECTION_INSTANCE) {
      const object = data.shapes?.objects.find(o => o.id === target.nodeId)
      return object && { kind: 'shape', instanceId: target.instanceId, nodeId: object.id, visible: object.visible !== false, frozen: object.frozen === true, renderable: object.renderable !== false }
    }
    if (target.instanceId === PRIMITIVE_SELECTION_INSTANCE) {
      const object = data.modeling?.objects.find(item => item.id === target.nodeId)
      return object && { kind: 'primitive', instanceId: target.instanceId, nodeId: object.id,
        visible: object.visible !== false, frozen: object.frozen === true, renderable: object.renderable !== false }
    }
    const instance = data.content?.instances[target.instanceId]
    if (target.nodeId === MODEL_INSTANCE_NODE_ID) return { kind: 'instance', instanceId: target.instanceId,
      visible: instance?.visible !== false, frozen: instance?.frozen === true, renderable: instance?.renderable !== false }
    const node = instance?.nodes[target.nodeId]
    const info = (target.instanceId === 'primary' ? primary : lookup(instance?.assetId ?? ''))?.inventory?.nodes.find(item => item.id === target.nodeId)
    return info && { kind: 'node', instanceId: target.instanceId, nodeId: target.nodeId,
      visible: node?.visible ?? info.visible, frozen: node?.frozen === true, renderable: node?.renderable !== false }
  }
  /** Capture the clicked object separately from the multi-selection used by scene actions. */
  const openContextMenu = (target: ModelSelection | undefined, visibility: ModelTreeVisibility | undefined, x: number, y: number,
    item?: ModelSceneTreeItem, anchor?: HTMLElement, actions?: ModelViewportContextActions) => {
    if (draft.isTransactionActive() || creationOwner !== undefined) return
    const key = target && modelSelectionKey(target)
    const keys = key && !selected.selectedIds.has(key) ? [key] : selectedSceneTargetKey && !key ? [] : Array.from(selected.selectedIds)
    if (key) setSceneTargetKey(undefined)
    if (key && !selected.selectedIds.has(key)) setSelected(createLayerSelection(keys))
    setMenu({ kind: 'scene', x, y, keys, target, anchor, actions, visibility: visibility ?? (target ? visibilityFor(target) : keys.length === 1 ? visibilityFor(modelSelectionFromKey(keys[0])) : undefined),
      rename: item?.visibility && (item.kind === 'primitive' || item.kind === 'shape' || item.kind === 'instance' || item.kind === 'node' || item.kind === 'camera' || item.kind === 'light' || item.kind === 'point')
        ? { id: item.id, name: item.name } : undefined })
  }
  const selectAll = () => selectMany(visibleTargets, 'replace', true)
  const deleteTargets = (targets: ModelSceneDeletionTargets) => {
    if (draft.isTransactionActive() || stale || !targets.primitiveIds.length && !targets.instanceIds.length && !targets.sceneObjectIds?.length && !targets.shapeIds?.length) return
    const removeFromDraft = (scene: typeof draft.scene) => {
      const source = scene.layers[0].model3d!, next = removeModelSceneObjects(source, targets)
      const remaining = new Set(lookAtWeightPaths(next))
      const removedWeights = lookAtWeightPaths(source).filter(path => !remaining.has(path))
      return { ...scene, layers: [{ ...scene.layers[0], model3d: next }],
        timelines: removeModelObjectTracks(scene.timelines, targets.instanceIds, targets.primitiveIds, targets.sceneObjectIds, removedWeights) }
    }
    try {
      content.model(removeFromDraft(draft.getCommittedScene()))
      model.change('Delete 3D objects', removeFromDraft)
      select(); setMenu(null)
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const deleteSelected = () => {
    if (!selectedSceneTargetKey) deleteTargets(modelSceneDeletionTargets(data, selections))
  }
  const remove = (target: ModelTreeVisibility) => deleteTargets({
    shapeIds: target.kind === 'shape' && target.nodeId ? [target.nodeId] : [],
    primitiveIds: target.kind === 'primitive' && target.nodeId ? [target.nodeId] : [],
    instanceIds: target.kind === 'instance' && target.instanceId !== 'primary' ? [target.instanceId] : [],
    sceneObjectIds: (target.kind === 'camera' || target.kind === 'light' || target.kind === 'point') && target.nodeId ? [target.nodeId] : [],
  })
  const contextSelections = contextMenu?.keys.map(modelSelectionFromKey) ?? []
  /** Object Copy uses the same command for toolbar, keyboard and captured menu
   * selection. Primitive-local topology IDs stay local to each independent copy. */
  const duplicateReason = (targets: readonly ModelSelection[]) => stale ? 'The 3D source changed.'
    : editSelection ? 'Exit Edit Mesh before duplicating objects.'
      : !targets.length || targets.some(target => target.instanceId !== PRIMITIVE_SELECTION_INSTANCE && target.instanceId !== SHAPE_SELECTION_INSTANCE) ? 'Select native objects to duplicate.'
        : (data.modeling?.objects.length ?? 0) + (data.shapes?.objects.length ?? 0) + targets.length > MAX_PRIMITIVE_OBJECTS ? 'Copy exceeds the 16-object budget.'
          : targets.some(target => { const object = [...(data.modeling?.objects ?? []), ...(data.shapes?.objects ?? [])].find(object => object.id === target.nodeId); return !object || object.frozen || object.visible === false }) ? 'Show and unfreeze the selected objects.' : undefined
  /** Select new independent objects and keep them visible inside isolation. */
  const selectCreatedObjects = (ids: readonly string[]) => {
    const source = draft.getCommittedScene().layers[0].model3d
    const targets = ids.map(nodeId => ({ instanceId: source?.shapes?.objects.some(o => o.id === nodeId) ? SHAPE_SELECTION_INSTANCE : PRIMITIVE_SELECTION_INSTANCE, nodeId }))
    selectMany(targets, 'replace')
    if (isolatedKeys) setIsolatedKeys(current => [...(current ?? []), ...targets.map(modelSelectionKey)])
  }
  /** Apply the same source-read-gated native Array command as MCP. */
  const arrayObjects = (settings: Readonly<Record<string, unknown>>, previewSource: Model3DData) => {
    if (duplicateReason(selections) || draft.isTransactionActive()) return false
    try {
      model.playback.handlePause()
      const basis = draft.getCommittedScene()
      if (basis.layers[0].model3d !== previewSource) throw new Error('The Array source changed. Reopen Object Array.')
      const command = makeModelObjectArrayCommand(basis, basis.layers[0].id, selections.map(target => target.nodeId), settings)
      if (!command) return false
      model.editor.dispatchCommand(command); selectCreatedObjects(command.result.createdObjectIds); return true
    } catch (error) { model.setError(error instanceof Error ? error.message : String(error)); return false }
  }
  /** Prepare the detached reflections once against the authoritative draft. */
  const mirrorObjects = (settings: ModelObjectMirrorSettings, previewSource: Model3DData) => {
    if (mirrorReason(selections) || draft.isTransactionActive()) return false
    try {
      model.playback.handlePause()
      const basis = draft.getCommittedScene()
      if (basis.layers[0].model3d !== previewSource) throw new Error('The Mirror source changed. Reopen Object Mirror.')
      const command = makeModelObjectMirrorCommand(basis, basis.layers[0].id, selections.map(target => target.nodeId), settings)
      model.editor.dispatchCommand(command)
      const ids = command.result.createdObjectIds
      if (!ids.every(id => draft.getCommittedScene().layers[0].model3d?.modeling?.objects.some(object => object.id === id))) return false
      selectCreatedObjects(ids)
      return true
    } catch (error) { model.setError(error instanceof Error ? error.message : String(error)); return false }
  }
  const contextTargetSelections = modelSceneDeletionTargets(data, contextSelections)
  const contextTargets: ModelSceneDeletionTargets = contextMenu?.visibility && !contextSelections.length
    && contextMenu.visibility.kind === 'instance' && contextMenu.visibility.instanceId !== 'primary'
    ? { ...contextTargetSelections, instanceIds: [contextMenu.visibility.instanceId] } : contextTargetSelections
  const referenceCloneReason = (targets: readonly ModelSelection[]) => targets.some(target => target.instanceId !== PRIMITIVE_SELECTION_INSTANCE)
    ? 'Select native mesh objects to create a reference clone.' : duplicateReason(targets)
  /** Native selections use local object IDs. A mesh or bone within an imported
   * model identifies its owning instance, once even in a multi-node selection. */
  const copySelection = (targets: readonly ModelSelection[]) => {
    const native = targets.every(t=>t.instanceId===PRIMITIVE_SELECTION_INSTANCE || t.instanceId===SHAPE_SELECTION_INSTANCE)
    const kind = native?'native' as const:'instance' as const
    const ids = native?targets.map(t=>t.nodeId):Array.from(new Set(targets.map(t=>t.instanceId)))
    const source = !native && primary?.inventory && !primary.isExplicitEmptyScene ? withModelContent(duplicationData,primary.inventory) : duplicationData
    const capacity=copyCapacity(source,kind,ids.length)
    const reason = native?duplicateReason(targets):stale || editSelection || selectedSceneTargetKey?'Finish the current edit first.':
      ids.some(id=>!source.content?.instances[id] || source.content.instances[id].frozen || source.content.instances[id].visible===false
        || id==='primary' && primary?.isExplicitEmptyScene)?'Select visible, unlocked models together or native objects together.':
        !capacity?'No more model slots are available.':undefined
    return {kind,ids,capacity,reason}
  }
  const group = copySelection(selections)
  const [copySteps,setCopySteps] = useState<CopySteps>(defaultCopySteps)
  const [continuous,setContinuous]=useState(false)
  const lastCopyTime=useRef(0)
  useEffect(()=>{if(activeObjectTool!=='clone')setContinuous(false)},[activeObjectTool])
  const allowReference=!referenceCloneReason(selections)
  const copySettings:CopySteps=allowReference?copySteps:{...copySteps,cloneMode:'copy'}
  /** Publish one prepared history entry. Keeping only the last group selected
   * allows continuous cloning without growing the selection exponentially. */
  const duplicateObjects = (targets: readonly ModelSelection[], mode?: ModelObjectCloneMode, batch=false) => {
    const {kind,ids,reason}=copySelection(targets)
    if(reason || draft.isTransactionActive() || draft.getCommittedScene().layers[0].model3d!==duplicationData)return
    try {
      model.playback.handlePause()
      const basis=draft.getCommittedScene()
      const settings={...copySteps,count:batch?copySteps.count:1,cloneMode:mode??(referenceCloneReason(targets)?'copy':copySteps.cloneMode)}
      const command=makeRepeatCopiesCommand(basis,basis.layers[0].id,kind,ids,settings,primary?.inventory)
      model.editor.dispatchCommand(command)
      if(kind==='native')selectCreatedObjects(command.result.last)
      else {
        const next=command.result.last.map(instanceId=>({instanceId,nodeId:MODEL_INSTANCE_NODE_ID}))
        selectMany(next,'replace')
        if(isolatedKeys)setIsolatedKeys(current=>[...(current??[]),...command.result.createdObjectIds.map(instanceId=>modelSelectionKey({instanceId,nodeId:MODEL_INSTANCE_NODE_ID}))])
      }
    } catch(error){model.setError(error instanceof Error?error.message:String(error))}
  }
  const arrayReason = (targets: readonly ModelSelection[]) => targets.some(target => target.instanceId === SHAPE_SELECTION_INSTANCE)
    ? 'Snapshot Shape curves into a mesh before Array.' : duplicateReason(targets)
  /** Mirror starts with visible native meshes, including reference occurrences. */
  const mirrorReason = (targets: readonly ModelSelection[]) => targets.some(target => target.instanceId !== PRIMITIVE_SELECTION_INSTANCE)
    ? 'Select native mesh objects to mirror.' : duplicateReason(targets)
  const meshMenuTarget = contextMenu?.target ?? (contextSelections.length === 1 ? contextSelections[0] : undefined)
  const editTarget = meshMenuTarget?.instanceId === PRIMITIVE_SELECTION_INSTANCE
    ? data.modeling?.objects.find(object => object.id === meshMenuTarget.nodeId) : undefined
  const meshMenuTargetCount = meshMenuTarget ? 1 : contextSelections.length
  /** Share mesh eligibility between both entry points. Only one visible, editable native primitive can own the session. */
  const meshEditReason = (target: PrimitiveObject | undefined, count: number) => {
    if (stale) return 'The 3D source changed while this editor was open.'
    if (count !== 1) return 'Select one primitive to enter Edit Mesh.'
    if (!target) return 'Edit Mesh supports authored Box, Sphere, Cylinder, Cone and Plane primitives.'
    if (target.referenceOf) return 'Edit the source mesh of this reference clone.'
    if (target.visible === false) return 'Show this primitive in the viewport before editing.'
    if (target.frozen) return 'Unfreeze this primitive before editing.'
    if (isolatedKeySet && !isolatedKeySet.has(modelSelectionKey({ instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: target.id })))
      return 'Exit isolation or include this primitive before editing.'
  }
  /** Open a component-selection session against the primitive's current topology, without editing the source. */
  const enterMeshEdit = (target: PrimitiveObject | undefined, count: number, mode: PolySelectionMode = 'vertex') => {
    if (!target || meshEditReason(target, count) || draft.isTransactionActive()) return
    select({ instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: target.id })
    setEditSelection({ objectId: target.id, sourceFingerprint: topologyFingerprint(objectMeshSnapshot(target)), mode, ids: [] })
    setPropertiesTab('object')
    setWorkspace('modeling')
  }
  /** Enter a component mode directly or switch it within the active session. */
  const changeEditMode = (mode: PolySelectionMode) => {
    if (stale || draft.isTransactionActive()) return
    if (!editSelection) { enterMeshEdit(selectedPrimitive, selections.length, mode); return }
    setEditSelection(current => {
      if (!current || current.mode === mode) return current
      const object = data.modeling?.objects.find(candidate => candidate.id === current.objectId)
      return { ...current, mode, ids: object ? convertPolySelection(objectMeshSnapshot(object), current, mode) : [] }
    })
  }
  /** Expand clicked components using the source topology. A context click on an
   * already-selected component keeps the IDs and their order for Target Weld. */
  const selectPoly = (ids: readonly string[], mode: SelectionMode, preserveOnHit = false) => {
    if (stale || draft.isTransactionActive()) return
    setEditSelection(current => {
      const object = data.modeling?.objects.find(value => value.id === current?.objectId)
      if (!current || !object) return current
      const mesh = objectMeshSnapshot(object)
      const expanded = expandPolySelectionIds(mesh, current.mode, ids)
      if (preserveOnHit && (!expanded.length || expanded.every(id => current.ids.includes(id)))) return current
      return { ...current, ids: updatePolySelection(current.ids, expanded, mode) }
    })
  }
  const editObject = data.modeling?.objects.find(object => object.id === editSelection?.objectId)
  /** Dispatch component commands from the Inspector or a command menu. Select Linked expands the
   * selected face IDs through the same element traversal as viewport picking. */
  const startMeshTool = (tool: MeshTool) => {
    if (stale || !editSelection || !editObject || draft.isTransactionActive()) return
    setPropertiesTab('object')
    if (tool === 'select-linked') {
      if (editSelection.mode !== 'polygon' || !editSelection.ids.length) return
      const ids = expandPolySelectionIds(objectMeshSnapshot(editObject), 'element', editSelection.ids)
      setEditSelection({ ...editSelection, mode: 'element', ids })
    } else {
      openPanel('modeling', 'properties')
      if (tool === 'extrude-face') extrusion.start()
      else polyTools.start(tool)
    }
  }
  /** Bind viewport shortcuts to the same selection validation and draft lease as the Inspector. */
  const canStartMeshTool = (kind: MeshTool) => !!editSelection && !!editObject && !stale && !draft.isTransactionActive()
    && meshToolsForSelection(editSelection, objectMeshSnapshot(editObject)).some(item => item.tool === kind && !item.disabled)
  const meshInteraction: ModelMeshInteraction = {
    active: extrusion.active ? 'extrude-face' : polyTools.value?.request.kind,
    canStart: canStartMeshTool,
    start: kind => kind === 'extrude-face' ? extrusion.start() : polyTools.start(kind),
    previewId: kind => {
      if (kind === 'extrude-face') return extrusion.activeValue()?.operationId
      const value = polyTools.activeValue()
      if (value?.request.kind === kind) return value.operationId
    },
    sample: (kind, { distance, scale }) => {
      if (kind === 'extrude-face') {
        if (distance !== undefined) extrusion.update(distance)
        return
      }
      polyTools.changeRequest(request => {
        if (request.kind !== kind) return request
        if (request.kind === 'bevel-face') return { ...request, parameters: { ...request.parameters,
          distance: distance ?? request.parameters.distance, capScale: scale ?? request.parameters.capScale } }
        if (distance !== undefined && request.kind === 'chamfer-edges') return { ...request, parameters: { width: distance } }
        if (distance !== undefined && request.kind === 'fillet-edges') return { ...request, parameters: { ...request.parameters, radius: distance } }
        return request
      })
    },
    commit: kind => kind === 'extrude-face' ? extrusion.commit() : polyTools.commit(),
    cancel: kind => kind === 'extrude-face' ? extrusion.cancel() : polyTools.cancel(),
    connect: () => {
      if (!canStartMeshTool('connect-edges')) return false
      startMeshTool('connect-edges')
      return true
    },
    adjustEdge: polyTools.adjustEdge,
    error: extrusion.error ?? polyTools.error,
  }
  /** Select an edge pattern without touching model source or its history. */
  const selectEdgePattern = (action: EdgeSelectionAction) => {
    if (stale || draft.isTransactionActive() || editSelection?.mode !== 'edge' || !editSelection.ids.length || !editObject) return
    setEditSelection({ ...editSelection, ids: expandEdgeSelection(objectMeshSnapshot(editObject), editSelection.ids, action) })
  }
  /** Resolve the current evaluated mesh for view-local component actions.
   * A stale fingerprint leaves the edit session to its normal cleanup. */
  const currentSelectionMesh = () => {
    if (stale || draft.isTransactionActive() || !editObject || !editSelection) return
    const mesh = objectMeshSnapshot(editObject)
    if (topologyFingerprint(mesh) === editSelection.sourceFingerprint) return mesh
  }
  /** Apply one ring using the same target in all component command surfaces. */
  const stepComponentSelection = (action: PolySelectionStepAction) => {
    if (!editSelection?.ids.length || !supportsPolySelectionStep(editSelection.mode)) return
    const mesh = currentSelectionMesh()
    if (mesh) setEditSelection({ ...editSelection, ids: stepPolySelection(mesh, editSelection.mode, editSelection.ids, action) })
  }
  /** Resolve queries against the current selection and view-local settings.
   * Vertex queries switch component domain and keep the mesh draft intact. */
  const runMeshSelection = (command: MeshSelectionCommand) => {
    if (!editSelection || editSelection.mode === 'object') return
    const mesh = currentSelectionMesh()
    if (!mesh) return
    if (command === 'invert') {
      setEditSelection({ ...editSelection, ids: invertPolySelection(mesh, editSelection.mode, editSelection.ids) })
    } else if (editSelection.ids.length && command === 'faces-by-angle' && editSelection.mode === 'polygon') {
      setEditSelection({ ...editSelection, ids: facesByAngle(mesh, editSelection.ids, faceSelectionAngle) })
    } else if (editSelection.ids.length && editSelection.mode === 'vertex' && command !== 'faces-by-angle') {
      const mode = command === 'edges-by-vertex' ? 'edge' : 'polygon'
      setEditSelection({ ...editSelection, mode, ids: componentsByVertex(mesh, editSelection.ids, mode, vertexMatch) })
    }
  }
  /** Select whole components in mesh order without traversing a loop or island for every individual ID. */
  const selectAllComponents = () => {
    if (!editSelection || editSelection.mode === 'object' || !editObject || stale || draft.isTransactionActive()) return
    setEditSelection({ ...editSelection, ids: polyComponentIds(objectMeshSnapshot(editObject), editSelection.mode) })
  }
  /** Open the menu for the actively edited mesh, including when the click misses
   * a component or the keyboard opens the menu for the existing selection. */
  const openMeshContextMenu = (id: string | undefined, x: number, y: number, anchor: HTMLElement, actions: ModelViewportContextActions) => {
    if (!editSelection || stale || draft.isTransactionActive()) return
    if (id) selectPoly([id], 'replace', true)
    setMenu({ kind: 'mesh', x, y, anchor, actions, objectId: editSelection.objectId })
  }
  /** Return focus to the originating pane if the menu still owns keyboard focus. */
  const closeMenu = () => {
    const anchor = menu?.anchor
    if (anchor?.ownerDocument.activeElement?.closest('[data-context-menu]')) anchor.focus({ preventScroll: true })
    setMenu(null)
  }
  /** The material graph and library commit validated patches to the same draft. */
  const updateMaterial = (patch: Partial<ModelMaterial>) => {
    if (!materialTarget || stale) return
    try { change(materialTarget.apply(patch)) }
    catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Commit assignment and any new material together, retaining the current slot. */
  const assignImportedMaterial = (kind: 'assign' | 'unique', existingId?: string) => {
    if (!activeSlot || !instance || !materialInventory || !selectedNode || selections.length !== 1 || stale) return
    const id = existingId ?? `u_${crypto.randomUUID().replaceAll('-', '')}`
    const name = kind === 'unique' ? `${modelMaterialName(materialInventory, activeSlot.materialId, instance).slice(0, 104)} (Unique)` : 'New Material'
    try {
      const next = editImportedMaterialBinding(instance, materialInventory, selectedNode.id, activeSlot.id,
        kind === 'assign' ? { kind, id } : { kind, id, name })
      if (next !== instance) change({ ...inspectorData, content: { ...inspectorData.content!,
        instances: { ...inspectorData.content!.instances, [instanceId]: next } } })
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Share the same scene asset and slot commands between Modeling and Material. */
  const assignPrimitiveMaterial = (scope: PrimitiveMaterialScope, kind: 'assign' | 'new' | 'unique' | 'surface', existingId?: string) => {
    if (!selectedPrimitive || selections.length !== 1 || stale || draft.isTransactionActive()) return
    const id = existingId ?? `pbr_${crypto.randomUUID().replaceAll('-', '')}`
    const name = kind === 'unique' ? `${(activeSlot?.name ?? 'Surface').slice(0, 104)} (Unique)`
      : 'faceIds' in scope ? `Face Material ${Object.keys(modelingMaterials ?? {}).length + 1}` : `New Material ${Object.keys(modelingMaterials ?? {}).length + 1}`
    try {
      const result = editPrimitiveMaterial(data, selectedPrimitive.id, scope,
        kind === 'assign' || kind === 'surface' ? kind === 'assign' ? { kind, id } : { kind } : { kind, id, name })
      change(result.data)
      setMaterialId(result.slotId)
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const materialReplacement: MaterialReplacement | undefined = selectedPrimitive && activeSlot && selections.length === 1 ? {
    name: activeSlot.name, disabled: selectedPrimitive.frozen,
    choices: [
      ...(activeSlot.id === 'base' && materialSlotId ? [{ id: 'base', name: 'Object surface' }] : []),
      ...Object.entries(modelingMaterials ?? {}).filter(([id]) => id !== materialSlotId).map(([id, asset]) => ({ id, name: asset.name })),
    ],
    replace: id => { materialEditor.follow(); assignPrimitiveMaterial({ slotId: activeSlot.id }, id === 'base' ? 'surface' : 'assign', id) },
    makeUnique: () => { materialEditor.follow(); assignPrimitiveMaterial({ slotId: activeSlot.id }, 'unique') },
  } : instance && materialInventory && selectedNode && activeSlot && activeImportedSlot && selections.length === 1 ? {
    name: activeSlot.name, disabled: instance.frozen || instance.nodes[selectedNode.id]?.frozen,
    choices: [...Object.keys(materialInventory.materials), ...Object.keys(instance.materialAssets ?? {})]
      .filter(id => id !== activeMaterial).map(id => ({ id, name: modelMaterialName(materialInventory, id, instance) })),
    replace: id => { materialEditor.follow(); assignImportedMaterial('assign', id) },
    makeUnique: () => { materialEditor.follow(); assignImportedMaterial('unique') },
  } : undefined
  const materialAssignmentsView = () => <MaterialAssignmentControls editor={materialEditor} replacement={materialReplacement} blocked={materialBlocked}
    focusChooser={focusMaterialChooser} onFocusChooser={() => setFocusMaterialChooser(false)}
    onSelect={user => { setMaterialId(user.firstSlotId, user.selection); select(user.selection) }}
    isIsolated={user => isolatedKeys?.length === 1 && isolatedKeys[0] === modelSelectionKey(user.selection)}
    onIsolate={user => {
      materialEditor.pin()
      setIsolatedKeys(current => {
        const key = modelSelectionKey(user.selection)
        return current?.length === 1 && current[0] === key ? undefined : [key]
      })
    }}
    onFrozen={(user, frozen) => {
      materialEditor.pin()
      const { instanceId, nodeId } = user.selection
      commitMaterialStructure(frozen ? 'Freeze material user' : 'Unfreeze material user', current => setModelTreeFlag(current,
        { kind: instanceId === PRIMITIVE_SELECTION_INSTANCE ? 'primitive' : 'node', instanceId, nodeId, visible: true }, 'frozen', frozen, primary?.inventory))
    }} />
  /** Only the live polygon edit session may route a face assignment to the draft. */
  const assignSelectedFaceMaterial = (action: FaceMaterialAction) => {
    if (workspace !== 'modeling' || !editSelection?.ids.length || editSelection.mode !== 'polygon' || editSelection.objectId !== selectedPrimitive?.id
      || meshEditReason(selectedPrimitive, selections.length)) return
    assignPrimitiveMaterial({ faceIds: editSelection.ids }, action.kind, action.kind === 'assign' ? action.id : undefined)
  }
  /** Remember node selection only for its owning material slot. */
  const selectMaterialNode = (node?: MaterialNodeSelection) =>
    setMaterialNode(node && materialTarget ? { target: materialTarget.keyRoot, node } : undefined)
  /** Commit node creation, its position and any compatible cable as one edit. */
  const addMaterialNode: AddMaterialNode = (request, position, link) => {
    if (!materialTarget || stale) return
    const next = createMaterialNode(materialTarget, request, position, link)
    if (!next) return
    updateMaterial(next.patch)
    selectMaterialNode(next.selection)
  }
  /** Change the UV editor's target independently of the preview material. */
  const selectUvChannel = (channelId: string, pointId?: string) => {
    if (uvScope) setUvEditTarget({ objectId: uvScope, meshId: importedMesh?.id, channelId, pointId })
  }
  /** Publish an authored UV command through the private model draft's Undo path. */
  const applyUvEdit = (edit: ModelUvEdit) => {
    if (uvDisabled || projection.data || draft.isTransactionActive()) return
    try {
      if (selectedPrimitive && nativeUv) {
        const result = editPrimitiveUv(selectedPrimitive, nativeUv, edit)
        if (result.object !== selectedPrimitive) change(updatePrimitive(data, selectedPrimitive.id, () => result.object))
        selectUvChannel(result.selected, uvPointId)
      } else if (uvNodeId && importedMesh && instance && materialInventory) {
        const result = editImportedUv(instance, materialInventory, uvNodeId, importedMesh.id, edit)
        const content = inspectorData.content!
        change({ ...inspectorData, content: { ...content, instances: { ...content.instances, [instanceId]: result.instance } } })
        selectUvChannel(result.selected, uvPointId)
      }
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /**
   * Publish UV image links and any new project assets in the same draft
   * command. Geometry, other channels and shared source images are borrowed.
   */
  const writeUvTextures = (scene: ChronoScene, links: readonly ModelUvTextureLink[]): ChronoScene => {
    if (!uvChannel) throw new Error('Select a UV channel.')
    const layer = scene.layers[0], source = layer.model3d!
    const edit: ModelUvEdit = { kind: 'textures', channelId: uvChannel.id, value: links }
    let next: Model3DData
    if (selectedPrimitive) {
      next = updatePrimitive(source, selectedPrimitive.id, object =>
        editPrimitiveUv(object, primitiveUvSource(object, primitiveMeshSnapshot(object.geometry)), edit).object)
    } else {
      if (!uvNodeId || !importedMesh || !materialInventory || !primary?.inventory) throw new Error('Select an editable UV mesh.')
      const base = withModelContent(source, primary.inventory), modelContent = base.content!
      const result = editImportedUv(modelContent.instances[instanceId], materialInventory, uvNodeId, importedMesh.id, edit)
      next = { ...base, content: { ...modelContent, instances: { ...modelContent.instances, [instanceId]: result.instance } } }
    }
    return { ...scene, layers: [{ ...layer, model3d: next }],
      assets: retainDraftTextureAssets(next, scene.assets, content.initial.assets) }
  }
  const uvTextureLinks = uvChannel?.textures ?? []
  const uvTextureScope = uvSelectionScope
  const uvAtlasTile = uvChannel?.packing?.tiles?.[uvViewTile] || uvTextureLinks.some(link => link.tile === uvViewTile)
    ? uvViewTile : BASE_UV_TILE
  const selectedReference = uvTextureReference?.scope === uvTextureScope && uvTextureReference.tile === uvAtlasTile
    && uvTextureLinks.some(link => link.tile === uvAtlasTile && link.assetId === uvTextureReference.assetId)
    ? uvTextureReference.assetId : uvTextureLinks.filter(link => link.tile === uvAtlasTile).at(-1)?.assetId
  const canAssignUvTexture = !!textureAssignment && !!uvChannel && !textureDisabled && uvAtlasTile === BASE_UV_TILE
    && textureChannels.some(channel => channel.id === uvChannel.id) && (!textureSet || textureSet.uvChannelId === uvChannel.id)
  const textureDestination: UvTextureDestination = canAssignUvTexture && !preferUvReference ? texturePort : 'reference'
  type MaterialUvInput = { assignment: ModelTextureAssignment; port: MaterialTexturePortId; sourceResolution?: UvPoint }
  const uvMaterialInput = textureDestination !== 'reference' && textureAssignment
    ? { assignment: textureAssignment, port: textureDestination } : undefined
  const textureInputName = (port: MaterialTexturePortId) => MODEL_TEXTURE_INPUTS.find(([id]) => id === port)![1]
  /** Keep the visible reference choice in the workspace owner across the painter. */
  const selectUvReference = (assetId: string) => {
    setUvTextureReference({ scope: uvTextureScope, tile: uvAtlasTile, assetId })
    setPreferUvReference(true)
    setUvTextureVisible(true)
    uvAtlasDisplay.setShowReference(false)
  }
  /** Pick an exact assignment and its output port before reviewing or editing. */
  const selectUvMaterialInput = ({ assignment, port }: MaterialUvInput) => {
    setMaterialId(assignment.slotId)
    setTexturePort(port)
    setTextureDisplay('set')
    setPreferUvReference(false)
    setUvTextureVisible(true)
    uvAtlasDisplay.setShowReference(false)
  }
  /** Associate the image and route its port in the same scene command. */
  const writeUvMaterialImage = (data: Model3DData, { assignment, port, sourceResolution }: MaterialUvInput,
    image: Pick<Asset, 'id' | 'type' | 'editableImage'>): Model3DData => {
    if (!uvChannel) throw new Error('Select a UV channel.')
    const source = assignment.kind === 'imported' && primary?.inventory ? withModelContent(data, primary.inventory) : data
    return assignModelUvTexture(source, assignment, port, uvChannel, image, materialInventory, sourceResolution)
  }
  /** Preserve shared image assets and the other input bindings on publication. */
  const publishUvMaterialImage = (scene: ChronoScene, input: MaterialUvInput, image: Asset): ChronoScene => {
    const layer = scene.layers[0]
    const model3d = writeUvMaterialImage(layer.model3d!, input, image)
    const assets = scene.assets.some(asset => asset.id === image.id) ? scene.assets : [...scene.assets, image]
    return { ...scene, layers: [{ ...layer, model3d }], assets: retainDraftTextureAssets(model3d, assets, content.initial.assets) }
  }
  const uvTextureBasis = draft.getCommittedScene()
  const uvTexturesDisabled = uvDisabled || !!projection.data || !uvChannel
  /** Reject a stale file chooser or image editor before adopting its assets. */
  const assertUvTextureTarget = () => {
    session.assertCurrent(main.getRevision(), main.getDocumentSignal(), main.isTransactionActive())
    if (uvTexturesDisabled || draft.getCommittedScene() !== uvTextureBasis || draft.isTransactionActive())
      throw new Error('The UV draft changed. Open the current channel and try again.')
  }
  /** Add every selected image to the active tile as one reversible edit. */
  const addUvTextures = (tile: number, images: readonly Asset[]) => {
    assertUvTextureTarget()
    if (uvMaterialInput) {
      if (images.length !== 1) throw new Error('Choose one image for the material input.')
      const input = uvMaterialInput
      draft.dispatchCommand(modelClipCommand(content, `Assign ${textureInputName(input.port)} texture`, scene =>
        publishUvMaterialImage(scene, input, images[0])))
      selectUvMaterialInput(input)
      openPanel('uv', 'texture-image')
      return
    }
    const links = images.filter(asset => !uvTextureLinks.some(link => link.tile === tile && link.assetId === asset.id))
      .map(asset => ({ tile, assetId: asset.id }))
    if (!links.length) return
    const newAssets = images.filter(asset => !uvTextureBasis.assets.some(previous => previous.id === asset.id))
    draft.dispatchCommand(modelClipCommand(content, 'Add UV textures', scene =>
      writeUvTextures({ ...scene, assets: [...scene.assets, ...newAssets] }, [...uvTextureLinks, ...links])))
    selectUvReference(links.at(-1)!.assetId)
    openPanel('uv', 'texture-image')
  }
  /** Borrow the selected mesh and UV tile for live compositing. Apply adopts
   * a new image and replaces this exact atlas link in one draft command. */
  const openUvTextureDraft = (tile: number, initial: ImageDocumentSnapshot, name: string,
    options: { link?: ModelUvTextureLink; input?: MaterialUvInput } = {}) => {
    try {
      assertUvTextureTarget()
      if (paintingTexture) return false
      if (!selection || !uvChannel || !primary) throw new Error('Select a mesh with an available 3D preview.')
      const target = { ...selection, meshId: importedMesh?.id }
      const guide = uvTextureTileGuide(uvTopology, tile)
      const { input, link } = options
      const inputName = input && textureInputName(input.port)
      const details = [activeObject ?? session.layer.name, inputName, uvChannel.name, tile].filter(Boolean).join(' · ')
      const previewId = '__linked_uvw_material__'
      const previewModel = input && writeUvMaterialImage(inspectorData, input, { id: previewId, type: 'image' })
      const { id: uvChannelId } = uvChannel
      const editor: Omit<React.ComponentProps<typeof ModelLinkedTextureEditor>, 'onClose'> = { initial, preview: {
        label: 'Live UV texture model', details, camera: texturePreviewCamera(), selection: linkedTextureSelection(),
        draw(context, width, height, camera, frame) {
          const pausedData = frame && previewModel || inspectorData
          const resources = frame && previewModel ? Object.assign((id: string) => lookup(id), { imageForAsset: Object.assign(
            (id: string) => id === previewId ? frame.canvas : lookup.imageForAsset?.(id),
            { revision: (id: string) => id === previewId ? frame.revision : lookup.imageForAsset?.revision?.(id) },
          ) }) : lookup
          primary.draw(context, pausedData, width, height, resources, {
            camera, showGrid: false, isolated: [selection],
            uvTexturePreview: frame && !previewModel ? { target, uvChannelId, tile, image: frame.canvas, revision: frame.revision } : undefined,
          })
        },
      }, binding: {
        name, statusLabel: inputName ? `${inputName} · UV tile ${tile}` : `UV tile ${tile}`, ...guide,
        assertCurrent: assertUvTextureTarget,
        onApply: (document, dependencies, url, bytes) => {
          assertUvTextureTarget()
          const copy = makeApplyImageDocumentCmd(uvTextureBasis, { ...document, id: imageId() }, dependencies, url, bytes)
          draft.dispatchCommand(modelClipCommand(content, inputName ? `Apply ${inputName} texture copy` : 'Apply UV texture copy', scene => {
            const withCopy = copy.command.execute(scene)
            if (input) {
              const asset = withCopy.assets.find(asset => asset.id === copy.assetId)
              if (!asset) throw new Error('The published texture image is unavailable.')
              return publishUvMaterialImage(withCopy, input, asset)
            }
            return writeUvTextures(withCopy, link
              ? uvTextureLinks.map(entry => entry === link ? { ...entry, assetId: copy.assetId } : entry)
              : [...uvTextureLinks, { tile, assetId: copy.assetId }])
          }))
          if (input) selectUvMaterialInput(input)
          else selectUvReference(copy.assetId)
          openPanel('uv', 'texture-image')
        },
      } }
      enterLinkedTextureView(<ModelLinkedTextureEditor {...editor} onClose={closeLinkedTextureView} />)
      return true
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)); return false }
  }
  /** Seed the image editor from the asset while retaining this exact atlas link. */
  const openUvTexture = (link: ModelUvTextureLink, asset: Asset) => {
    try { openUvTextureDraft(link.tile, imageDocumentFromAsset(asset, uvTextureBasis.assets), asset.name, { link }) }
    catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Open an uncommitted document at the selected tile's aspect. Apply writes
   * the source and selected link together, so cancelling creates neither. */
  const createUvTexture = (tile: number) => {
    try {
      assertUvTextureTarget()
      const [width, height] = (uvMaterialInput && textureSet?.resolution) ?? uvChannel?.packing?.tiles?.[tile] ?? [1024, 1024]
      const scale = Math.min(1, IMAGE_DOCUMENT_LIMITS.dimension / Math.max(width, height))
      const name = `${activeObject ?? 'Texture'} · ${uvMaterialInput ? textureInputName(uvMaterialInput.port) : tile}`.slice(0, 200)
      const document = newImageDocument(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)), name)
      if (!openUvTextureDraft(tile, { document, assets: [] }, name, { input: uvMaterialInput })) return
      setUvViewTile(tile)
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  /** Remove the current atlas registration and retain shared project assets. */
  const removeUvTexture = (link: ModelUvTextureLink) => {
    try {
      assertUvTextureTarget()
      draft.dispatchCommand(modelClipCommand(content, 'Remove UV texture', scene =>
        writeUvTextures(scene, uvTextureLinks.filter(entry => entry !== link))))
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const uvTextureOpenScope = JSON.stringify([uvTextureScope, uvAtlasTile, activeSlot?.id, texturePort, preferUvReference, uvTexturesDisabled])
  const uvTextureOpenRequest = useRef<{ scope: string; controller: AbortController }>()
  const currentUvTextureOpenScope = useRef(uvTextureOpenScope)
  currentUvTextureOpenScope.current = uvTextureOpenScope
  useEffect(() => () => {
    const request = uvTextureOpenRequest.current
    if (request?.scope === uvTextureOpenScope) request.controller.abort()
  }, [uvTextureOpenScope])

  /** Open a native glTF image without mutating the shared imported asset.
   * Discard a late decode if the UV selection or private draft has changed. */
  const openEmbeddedUvTexture = async (source: ImportedUvTextureSource, input: MaterialUvInput) => {
    if (!selectedResource || paintingTexture) return
    uvTextureOpenRequest.current?.controller.abort()
    const controller = new AbortController()
    uvTextureOpenRequest.current = { scope: uvTextureOpenScope, controller }
    try {
      assertUvTextureTarget()
      const initial = await embeddedTextureDraft(selectedResource, source, controller.signal)
      if (controller.signal.aborted || currentUvTextureOpenScope.current !== uvTextureOpenScope) return
      openUvTextureDraft(BASE_UV_TILE, initial, initial.document.name, { input })
    } catch (failure) {
      if (!controller.signal.aborted && currentUvTextureOpenScope.current === uvTextureOpenScope)
        model.setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      if (uvTextureOpenRequest.current?.controller === controller) uvTextureOpenRequest.current = undefined
    }
  }

  const uvMaterialRows = uvAtlasTile === BASE_UV_TILE && uvChannel ? uvSlotOptions.flatMap(slot => {
    const assignment = textureSlotAssignment(slot.id)
    if (!assignment) return []
    const set = modelTextureSet(inspectorData, assignment)
    const surface = assignment.kind === 'imported' && materialInventory
      ? importedMaterialSurface(instance, materialInventory, slot.materialId) : undefined
    const sources = surface && selectedResource && assignment.kind === 'imported'
      ? importedUvTextureSources(selectedResource, surface, uvChannel,
        instance?.materialUvBindings?.[assignment.nodeId]?.[assignment.slotId], set) : undefined
    const matchingSet = set?.uvChannelId === uvChannel.id ? set : undefined
    return MODEL_TEXTURE_INPUTS.flatMap(([port, label]) => {
      const asset = matchingSet && projectTextures.find(image => image.id === modelTextureInputImage(matchingSet, port))
      const embedded = !asset && sources?.[port]
      if (!asset && !embedded) return []
      const input: MaterialUvInput = { assignment, port, sourceResolution: embedded ? [embedded.width, embedded.height] : undefined }
      const name = asset?.name ?? (embedded ? embedded.name : label)
      const editUnavailable = embedded && embedded.transformed ? 'This embedded image uses a texture transform. Its original pixels are visible, but Texture Edit cannot preserve that transform.'
        : embedded && set && !matchingSet ? 'This material slot has a Texture Set on another UV channel.'
        : embedded && Math.max(embedded.width, embedded.height) > IMAGE_DOCUMENT_LIMITS.dimension
          ? 'Texture Edit supports images up to 4096 × 4096 pixels at their original resolution.' : undefined
      return [{ key: `${textureAssignmentKey(assignment)}:${port}`, name, embedded: embedded || undefined, asset: asset || undefined,
        binding: `${slot.name} · ${label}${embedded ? ' · Embedded image' : ''}`,
        editUnavailable, active: !(preferUvReference && selectedReference) && activeSlot?.id === slot.id && texturePort === port,
        preview: () => { selectUvMaterialInput(input); openPanel('uv', 'texture-image') },
        edit: () => {
          if (embedded) { void openEmbeddedUvTexture(embedded, input); return }
          if (!asset) return
          try {
            openUvTextureDraft(BASE_UV_TILE, imageDocumentFromAsset(asset, uvTextureBasis.assets), asset.name, { input })
          } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
        },
        material: () => {
          selectUvMaterialInput(input)
          materialEditor.follow()
          setMaterialFocusPort(port)
          openPanel('material', 'material-graph')
        },
      }]
    })
  }) : []
  const activeUvMaterial = uvMaterialRows.find(row => row.active)
  const activeUvEmbedded = activeUvMaterial?.embedded
  const linkedUvTexture = (textureTile === uvAtlasTile && textureSet?.uvChannelId === uvChannel?.id ? linkedTexture || undefined : undefined)
    ?? activeUvMaterial?.asset
  const showUvReference = !!selectedReference && (preferUvReference || !linkedUvTexture && !activeUvEmbedded)
  const activeUvReference = showUvReference ? projectTextures.find(asset => asset.id === selectedReference) : undefined
  const atlasTexture = activeUvReference ?? linkedUvTexture
  const atlasEmbedded = !showUvReference && !linkedUvTexture && activeUvEmbedded && selectedResource
    ? { ...activeUvEmbedded, resource: selectedResource } : undefined
  const uvTextureActions = uvTextureScope && uvChannel ? {
    scope: uvTextureScope, disabled: uvTexturesDisabled, singleImage: !!uvMaterialInput,
    destinationLabel: uvMaterialInput ? textureInputName(uvMaterialInput.port) : 'Atlas Reference',
    replacedImageName: uvMaterialInput ? activeUvMaterial?.name : undefined,
    activeReferenceId: showUvReference ? selectedReference : undefined,
    assets: draft.scene.assets, create: createUvTexture, add: addUvTextures, open: openUvTexture, remove: removeUvTexture,
    selectReference: selectUvReference, materialImages: uvMaterialRows,
  } : undefined
  const uvPreviewItems = [...uvMaterialRows, ...uvTextureLinks.filter(link => link.tile === uvAtlasTile).flatMap(link => {
    const asset = projectTextures.find(image => image.id === link.assetId)
    return asset ? [{ key: `reference:${link.tile}:${asset.id}`, name: asset.name, binding: `Atlas Reference · ${link.tile}`, asset,
      active: activeUvReference?.id === asset.id, preview: () => selectUvReference(asset.id), edit: () => openUvTexture(link, asset) }] : []
  })]
  const openUvTexturePreview = () => {
    if (!uvPreviewItems.some(item => item.active)) uvPreviewItems[0]?.preview()
    openPanel('uv', 'texture-image')
  }
  const uvTextureControls = (compact: boolean) => uvTextureActions && uvChannel && <ModelUvLinkedTextures
    compact={compact} key={uvTextureActions.scope} channel={uvChannel} actions={uvTextureActions} tile={uvAtlasTile}
    onTile={setUvViewTile} slots={uvSlotOptions} assignment={activeSlot?.id} onSlot={setMaterialId}
    destination={textureDestination} onDestination={value => {
      setPreferUvReference(value === 'reference')
      if (value !== 'reference') { setTexturePort(value); setTextureDisplay('set') }
    }} canAssign={canAssignUvTexture} showTexture={uvTextureVisible} onShowTexture={setUvTextureVisible}
    focusRequest={workspaceShortcut?.key === '3' ? workspaceShortcut : undefined}
    onOpenPreview={openUvTexturePreview} />
  /** Submit a seam or UV cut as one authored command against the current draft. */
  const applyUvEdges = (operation: UvEdgeEdit, ids: readonly string[]) => {
    if (uvDisabled || projection.data || !uvTopology || !uvChannel || draft.isTransactionActive() || !ids.length) return
    try {
      const corners = operation === 'cut' ? uvCutCorners(uvTopology, ids) : {}
      model.change({ mark: 'Mark UV seam', clear: 'Clear UV seam', cut: 'Cut UV' }[operation], scene => {
        const previous = scene.layers[0].model3d!
        let next: Model3DData
        if (selectedPrimitive) {
          next = updatePrimitive(previous, selectedPrimitive.id, object =>
            editPrimitiveUvEdges(object, primitiveUvSource(object, objectMeshSnapshot(object)), uvChannel.id, operation, ids, corners))
        } else {
          if (!uvNodeId || !importedMesh || !materialInventory || !primary?.inventory) return scene
          const base = withModelContent(previous, primary.inventory)
          const content = base.content!
          const instance = editImportedUvEdges(content.instances[instanceId], materialInventory, uvNodeId, importedMesh.id,
            uvChannel.id, operation, ids, corners)
          next = { ...base, content: { ...content, instances: { ...content.instances, [instanceId]: instance } } }
        }
        return { ...scene, layers: [{ ...scene.layers[0], model3d: next }] }
      })
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const uvAtlasActions = useModelUvAtlasActions({
    topology: uvTopology, channel: uvChannel, selection: uvSelection, projection,
    disabled: uvDisabled, onEdit: applyUvEdit, onEdgeEdit: applyUvEdges,
  })
  /** Rebind the selected mesh's input without editing its shared PBR material. */
  const updateMaterialUv = (port: MaterialTexturePortId, channel: string) => {
    if (!instance || !materialInventory || !selectedNode || !activeImportedSlot || stale || selections.length !== 1 || draft.isTransactionActive()) return
    try {
      const next = bindImportedMaterialUv(instance, materialInventory, selectedNode.id, activeImportedSlot.id, port, channel)
      const content = inspectorData.content!
      change({ ...inspectorData, content: { ...content, instances: { ...content.instances, [instanceId]: next } } })
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const advancedUvTextureTools = () => <ModelTextureInspector target={activeObject ?? session.layer.name} resource={selectedResource} index={selectedTexture}
      instances={Object.values(inspectorData.content?.instances ?? {}).filter(part => part.assetId === (instance?.assetId ?? data.assetId))}
      onSelect={index => { setTextureIndex(index); setTextureDisplay('embedded') }}>
      <ModelTextureSetControls assignment={activeSlot?.id} assignments={[]}
        channels={textureAssignment ? textureChannels : []} set={textureSet} images={projectTextures}
        port={texturePort} tile={textureTile} showingSet={showTextureSet} disabled={textureDisabled}
        onAssignment={id => { setMaterialId(id); setTextureDisplay('set') }}
        onPort={port => { setTexturePort(port); setTextureDisplay('set'); setPreferUvReference(false) }}
        onCreate={() => {
          if (!textureAssignment || !textureChannels[0]) return
          const linkedChannel = textureAssignment.kind === 'primitive' || textureAssignment.meshId === importedMesh?.id
            ? uvChannel?.id : undefined
          const channel = textureChannels.find(channel => channel.id === linkedChannel)
            ?? textureChannels.find(channel => channel.set === 0) ?? textureChannels[0]
          editTextureSet({ id: `texture_${crypto.randomUUID().replaceAll('-', '')}`, assignment: textureAssignment,
            uvChannelId: channel.id, resolution: channel.packing?.tiles?.[1001] ?? [1024, 1024], images: {} })
          setTextureDisplay('set')
        }}
        onUpdate={editTextureSet} onRemove={() => editTextureSet()} onEditTexture={openTextureEditor} />
      {textureSet && showTextureSet && <ModelTextureLayerControls layers={textureSet.layers ?? []} port={texturePort}
        active={textureLayer} brush={textureBrush} disabled={textureDisabled} onSelect={setTextureLayerId}
        surface={surfaceBrush} onSurface={setSurfaceBrush} editingMask={editingTextureMask} faceIds={faceIds}
        polygonFill={polygonFillMode} onPolygonFill={setPolygonFillMode} canPickFaces={!!surfaceTarget && !!primary?.inspector?.pickTextureFace}
        presets={textureSet.brushPresets ?? []} onPresets={(brushPresets, label) => editTextureSet({ ...textureSet, brushPresets }, label)}
        onLoadPreset={preset => { updateTextureBrush(preset.brush); setSurfaceBrush(preset.viewport) }}
        onEditingMask={editing => setTextureMaskEditId(editing ? textureLayer?.id : undefined)}
        onEdit={(layers, label) => editTextureSet({ ...textureSet, layers }, label)}
        onBrush={updateTextureBrush} />}
      {showTextureSet && textureTile === BASE_UV_TILE && textureSet && textureUvChannel && surfaceTarget && reprojectPort
        && primary?.inspector?.captureTextureReprojection && <ModelTextureReprojectionControls
          key={`${bakeScope}:${reprojectPort}`} scope={bakeScope} basis={inspectorData} media={lookup} source={textureUvChannel}
          channels={textureChannels} port={reprojectPort} disabled={textureDisabled}
          onPreview={view => { setBakePreview(undefined); setReprojection(view); openPanel('uv', 'texture-image') }}
          capture={(destination, mipLevel) => {
            const surface = primary.inspector!.captureTextureReprojection!(inspectorData, surfaceTarget, destination.set, reprojectPort, lookup)
            const request = readReprojectionSource(textureSet, textureChannels, lookup.imageForAsset!, reprojectPort, surface)
            if (mipLevel === undefined) return request
            const mesh = selectedPrimitive ? nativeSkinInputMesh(selectedPrimitive) : undefined
            const native = mesh && selectedPrimitive ? primitiveUvSource(selectedPrimitive, mesh) : undefined
            const imported = selectedNode && materialUvMesh ? selectedResource?.readUvMesh?.(selectedNode.id, materialUvMesh,
              instance?.meshUvs?.[selectedNode.id]?.[materialUvMesh.id]) : undefined
            const channel = (native?.channels ?? imported?.channels)?.find(item => item.id === destination.id)
            const faces = mesh ? primitiveUvProjectionFaces(mesh) : imported?.projectionFaces
            if (!channel || !faces) throw new Error('Mip padding needs the destination UV island topology.')
            const topology = buildUvTopology(faces, channel, corner => uvCornerPointId(channel, corner))
            return { ...request, mip: { level: mipLevel, faceIslands: Object.fromEntries(topology.faceIsland) } }
          }} />}
      {showTextureSet && textureSet && savedReprojection && <button type="button" className={taskStyles.listButton} disabled={textureDisabled}
        onClick={() => editTextureSet({ ...textureSet, reprojections: textureSet.reprojections!.filter(record => record !== savedReprojection) },
          'Remove texture reprojection')}>Remove reprojected copy</button>}
      {showTextureSet && surfaceTarget && primary?.inspector?.captureTextureBake && <ModelTextureBakeControls
        key={bakeScope} scope={bakeScope} sources={modelBakeSources(inspectorData, primary, lookup, surfaceTarget)}
        basis={inspectorData} lookup={lookup} tile={textureTile} resolution={textureTiles[textureTile]} disabled={textureDisabled}
        onPreview={view => { setReprojection(undefined); setBakePreview(view); openPanel('uv', 'texture-image') }}
        capture={(source, mode) => primary.inspector!.captureTextureBake!(inspectorData, surfaceTarget, source, lookup, mode)} />}
      {showTextureSet && MESH_BAKE_PORTS.filter(port => textureSet?.[MESH_BAKE_FIELDS[port]]?.some(item => item.tile === textureTile)).map(port =>
        <button key={port} type="button" className={taskStyles.listButton} disabled={textureDisabled} onClick={() => changeMeshBake(port, true)}>
          Remove baked {port === 'aoMap' ? 'AO' : 'normal'}
        </button>)}
    </ModelTextureInspector>
  const faceBinding = materialEditor.followSlot && materialEditor.material?.kind === 'imported' ? materialEditor.material : undefined
  const faceInstance = faceBinding && inspectorData.content?.instances[faceBinding.instanceId]
  const readFaceUv = materialPreviewSource?.readFaceUvTriangles
  const materialEditorProps = {
    uvSource: faceBinding && faceInstance && readFaceUv ? {
      revision: draft.getCommittedScene(),
      read: (headId: string, signal: AbortSignal) => readFaceUv(faceInstance, faceBinding.id, headId, signal),
    } : undefined,
    target: materialTarget, stack: materialStack, drawTexture: materialPreviewSource?.drawTexturePreview,
    cameraMemory: materialGraphCameras.current,
    baseColorImageName: materialEditor.followSlot ? projectTextures.find(asset => asset.id === explicitModelBaseColorImage(textureSet))?.name : undefined,
    onEditTexture: materialEditor.followSlot && textureSet && !textureDisabled ? openTextureEditor : undefined,
    active: materialNode?.target === materialTarget?.keyRoot ? materialNode?.node : undefined,
    onSelect: selectMaterialNode, disabled: stale, onChange: updateMaterial, onAdd: addMaterialNode,
  }
  const taskInspector: Partial<Record<ModelWorkspace, () => React.ReactNode>> = {
    uv: () => <ModelUvInspector target={activeObject} layouts={uvLayouts} layout={uvLayout} onSelect={setUvSet}>
      {uvTextureControls(false)}
      {(textureAssignment || selectedTexture !== undefined) && <details className={taskStyles.section}>
        <summary>Texture Set and bake tools</summary>
        {advancedUvTextureTools()}
      </details>}
      {(importedMeshes?.length || activeUv && uvChannel && uvPointId) ? <>
        {importedMeshes && importedMesh && <div className={taskStyles.section}>
          <label className={taskStyles.field}>Mesh
            <select value={importedMesh.id} onChange={event => {
              if (uvScope) setUvEditTarget({ objectId: uvScope, meshId: event.target.value, channelId: '' })
            }}>
              {importedMeshes.map((mesh, index) => {
                const slot = materialInventory?.materialSlots?.[uvNodeId!]?.find(slot => slot.meshId === mesh.id)
                return <option key={mesh.id} value={mesh.id}>{slot && materialInventory
                  ? `Mesh ${index + 1} · ${modelMaterialName(materialInventory, slot.materialId, instance)}` : `Mesh ${index + 1}`}</option>
              })}
            </select>
          </label>
          {!importedUv && <p className={taskStyles.muted}>{importedMesh.vertexCount > IMPORTED_UV_POINT_LIMIT
            ? `UV inspection only · more than ${IMPORTED_UV_POINT_LIMIT} vertices` : 'This mesh has no editable UV attribute.'}</p>}
        </div>}
        {uvTopology && <ModelUvSelectionControls topology={uvTopology} selection={uvSelection} disabled={uvDisabled || !!projection.data} picking={uvPick}
          onPicking={primary?.inspector?.pickUvFace ? () => setUvPick(value => !value) : undefined} onEdgeEdit={applyUvEdges} />}
        {uvTopology && uvChannel && <ModelUvUnwrapControls
          selection={uvSelection} projection={projection} disabled={uvDisabled} actions={uvAtlasActions} />}
        {displayedTopology && uvChannel && <ModelUvQualityControls projection={projection} quality={quality}
          selection={uvSelection} layer={qualityLayer} onLayer={setQualityLayer} disabled={uvDisabled} />}
        {uvTopology && uvChannel && <ModelUvPackControls projection={projection} channel={uvChannel} topology={uvTopology}
          disabled={uvDisabled} onEdit={applyUvEdit} />}
        {displayedTopology && uvChannel && <ModelUvTransformControls topology={displayedTopology} selection={uvSelection}
          projection={projection} disabled={uvDisabled} />}
        {uvTopology && uvChannel && <ModelUvJoinControls topology={uvTopology} selection={uvSelection} projection={projection} actions={uvAtlasActions} />}
        {uvTopology && uvChannel && <ModelUvQuadFlowControls projection={projection} disabled={uvDisabled} />}
        {uvTopology && uvChannel && <ModelUvRelaxControls projection={projection} disabled={uvDisabled} />}
        {uvTopology && uvChannel && <ModelUvBrushControls projection={projection} disabled={uvDisabled} />}
        {projectionFaces?.length ? <ModelUvProjectionControls projection={projection} disabled={uvDisabled} calibrated={physicalUv} />
          : importedUv && importedUv.triangleCount > IMPORTED_UV_FACE_LIMIT
            ? <p className={taskStyles.muted}>Projection supports up to {IMPORTED_UV_FACE_LIMIT.toLocaleString()} triangles per mesh.</p> : null}
        {activeUv && uvChannel && uvPointId && <ModelUvControls key={`${uvScope}:${importedMesh?.id ?? ''}`}
          channels={activeUv.channels} channel={uvChannel} pointId={uvPointId} pointIds={uvPoints}
          disabled={uvDisabled || !!projection.data} previewing={!!projection.data}
          onChannel={id => selectUvChannel(id, uvPointId)} onPoint={id => selectUvChannel(uvChannel.id, id)} onEdit={applyUvEdit} />}
      </> : undefined}
    </ModelUvInspector>,
    material: () => <>
      {materialAssignmentsView()}
      {materialEditor.followSlot && textureAssignment && <ModelMaterialBaseColor key={textureAssignmentKey(textureAssignment)} assets={projectTextures}
        imageId={textureSet && modelTextureInputImage(textureSet, 'map')} disabled={textureDisabled}
        source={textureSet?.baseColorFromGraph ? materialUvMaps?.map && materialTextureUsesLayerStack(materialUvMaps.map)
          ? 'Material Graph' : 'Available to link' : 'Assignment image'}
        onSource={asset => setAssignmentBaseColor(textureAssignment, asset)}
        onEdit={openTextureEditor} />}
      <ModelMaterialNodes {...materialEditorProps} area="properties" />
    </>,
  }
  const manualRigPending = !!manualRig.draft || manualRig.picking || !!manualRig.restPending
  const menuBlocked = paintingTexture || stale || creationOwner !== undefined || draft.isTransactionActive()
  const softSelectionMeasurement = modelMeasurement(data)
  const softSelectionScale = fromModelMeters(1, softSelectionMeasurement)
  const softSelectionControls = editSelection && editSelection.mode !== 'object' && <MeshSoftSelectionControls settings={softSelection}
    onChange={setSoftSelection} disabled={menuBlocked || extrusion.active || polyTools.active || modifierTool.active}
    units={{ label: softSelectionMeasurement.unit, scale: softSelectionScale, defaultFalloff: defaultPolySoftSelection.falloff * softSelectionScale,
      min: .0001 * softSelectionScale, step: .01 * softSelectionScale }} />
  const selectedWorldMeasurement = selection && worldMeasurement?.source === data && worldMeasurement.key === modelSelectionKey(selection)
    ? worldMeasurement.value : null
  const viewportSourceDisabled = stale || !!projection.data || extrusion.active || polyTools.active
    || modifierTool.active || nativeRigPreview.active || importedSkin.preview.active || !!loopTool.draft
  const measurementBlocked = viewportSourceDisabled || !primary?.inventory
  /** Write settings through the same validated detail draft regardless of the
   * entry point. Active source gestures retain their transaction. */
  const changeMeasurement = (patch: Partial<ModelMeasurementSettings>) => {
    if (!measurementBlocked && !draft.isTransactionActive() && primary?.inventory) change(updateModelMeasurement(data, primary.inventory, patch))
  }
  /** Reveal a menu destination in the existing workspace and dock, preserving
   * selection. The current transaction retains ownership until it finishes. */
  const openPanel = (next: ModelWorkspace, panel: string, animationView?: ModelAnimationView) => {
    if (paintingTexture || stale || creationOwner !== undefined || draft.isTransactionActive()) return
    if (next !== workspace && manualRigPending) {
      model.setError('Finish or cancel the current rig edit before switching workspaces.')
      return
    }
    if (next !== 'modeling') setEditSelection(null)
    if (next === 'render' && panel === 'viewport') setRenderReview(true)
    setFocused(false)
    if (next !== 'animation') model.endCrossfade()
    setWorkspace(next)
    if (next === 'rig' && panel === 'skeleton') setAnimationTask('skeleton')
    if (next === 'animation' && animationView) chooseAnimationLayout(animationView)
    setPanelRequest({ workspace: next, panel, animationView })
  }
  /** Open editing panels in their saved dock, or in a separate desktop
   * window on first use. Their state stays with the workspace. */
  const openModelingPanel = (panel: string) => {
    setFocused(false)
    setPanelRequest({ workspace: 'modeling', panel, native: !!desktop, float: !!desktop })
  }
  const openObjectTool = (kind: ModelDuplicationRequest['kind']) => {
    objectToolsSession.open(kind, selections.length)
    openModelingPanel(MODELING_OBJECT_TOOL_PANEL)
  }
  const activePanelRequest = panelRequest?.workspace === workspace ? panelRequest : undefined
  const driverWorkspace = modelDriverWorkspace(workspace)
  const openLookAt = () => openPanel(driverWorkspace, MODEL_LOOK_AT_PANEL)
  const wires = useModelWireEditor(content, draft, {
    disabled: menuBlocked || manualRigPending || !!model.crossfade,
    onOpen: () => openPanel(driverWorkspace, MODEL_WIRE_PANEL),
    pause: pauseModel,
  })
  const lookAtLauncher = <ModelLookAtLauncher count={wires.data.lookAt?.links.length ?? 0} onOpen={openLookAt} />
  const lookAtPanel = <ModelLookAtPanel data={wires.data} sampled={data} primary={primary} lookup={lookup}
    selection={selection} selections={selections} disabled={wires.disabled || !!activeRigPreview || !!editSelection}
    protectedPaths={wires.unavailableTargets} driven={wires.driven}
    changeWeight={(path, value) => model.updateLayer(writeLookAtWeight(model.previewLayer, path, value))}
    edit={wires.editConnection} select={target => {
      openPanel(workspace === 'rig' ? 'modeling' : workspace, 'properties')
      setIsolatedKeys(undefined)
      select(target)
      if (target.instanceId === SCENE_OBJECT_SELECTION_INSTANCE) setSceneObjectToFrame(target.nodeId)
    }} />
  const contextMaterialSlot = workspace === 'modeling' && meshMenuTarget
    ? resolveModelMaterialSlot(inspectorData, meshMenuTarget,
      selection && modelSelectionKey(meshMenuTarget) === modelSelectionKey(selection) ? activeSlot?.id : undefined,
      owner => materialSourceFor(owner)?.inventory)
    : undefined
  /** Open the captured slot on either Modeling context surface. For a default
   * surface, publish an independent material and its binding before opening. */
  const openContextMaterial = (action: 'create' | 'assign' | 'edit') => {
    if (!contextMaterialSlot || contextMaterialSlot.reason || menuBlocked) return
    const address = contextMaterialSlot.address
    try {
      if (action === 'create' && !commitMaterialStructure('Create and assign material', current =>
        ensureExplicitModelMaterial(current, address, owner => materialSourceFor(owner)?.inventory))) return
      materialEditor.follow()
      const addressKey = modelSelectionKey(address)
      if (action === 'assign' && selected.selectedIds.has(addressKey)) {
        setSceneTargetKey(undefined)
        setSelected(current => createLayerSelection(current.selectedIds, addressKey))
      } else select(address)
      setMaterialId(address.slotId, address)
      if (action === 'assign') setFocusMaterialChooser(true)
      openPanel('material', action === 'assign' ? 'properties' : 'material-graph')
    } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
  }
  const inspectModifiers = () => { openPanel('modeling', 'properties'); setPropertiesTab('modifiers') }
  /** Reveal the existing viewport tool on the dock that owns the current
   * selection. A deferred request cannot act on a replacement selection. */
  const requestDuplication = (kind: ModelDuplicationRequest['kind']) => {
    if (menuBlocked || editSelection || (kind === 'mirror' ? mirrorReason(selections) : arrayReason(selections))) return
    openPanel('modeling', 'viewport')
    const request: NonNullable<typeof duplicationRequest> = {
      kind, selection: selections, consume: () => setDuplicationRequest(current => current === request ? undefined : current),
    }
    setDuplicationRequest(request)
  }
  const objectArray = editSelection ? undefined : { open: () => requestDuplication('array'), disabled: menuBlocked || !!arrayReason(selections) }
  const activeDuplicationRequest = duplicationRequest?.selection === selections ? duplicationRequest : undefined
  const characterPoseControls = !stale && instance && !instance.frozen && (rigNodes.some(node => node.kind === 'Bone') || instance.face) &&
    <ModelCharacterPoseControls key={`${instanceId}:${instance.revision}`} face={instance.face} poses={instance.poseLibrary ?? []} clip={workspace === 'animation' && !!model.timeline}
      timeline={model.timeline ?? undefined} onSpeech={(poseId,mask,weight,letter)=>{
        const clip = model.timeline
        if (!clip || stale || draft.isTransactionActive()) return
        model.playback.handlePause()
        try {
          model.change('Key speech notes',scene=>applySpeechNotes(scene,clip.id,{instanceId,poseId,mask,letter,weight}))
        } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
      }}
      onCapture={() => editCharacterPose('capture')} onSave={(name, mask) => editCharacterPose('save', undefined, name, mask)}
      onApply={(pose,mask,weight) => editCharacterPose('apply', pose, undefined, mask, weight)} onRemove={id => editCharacterPose('remove', instance.poseLibrary?.find(pose => pose.id === id))}
      onClearJoint={selectedJoint && instance.jointRotations?.[selectedJoint.id] ? () => {
        model.playback.handlePause()
        model.change('Clear joint offset', scene => clearModelJointOffset(scene, instanceId, selectedJoint.id))
      } : undefined} />
  const drivenPoseControls = authoredDriver ? modelWireTargetPaths(data) : undefined
  const poseDriverControls = rigTask === 'pose' && instance && rigNodes.some(node => node.kind === 'Bone') &&
    <ModelPoseDriverControls key={`pose-driver:${instanceId}:${instance.revision}`} revision={instance.revision} nodes={rigNodes}
      driver={authoredDriver} poses={instance.poseLibrary ?? []} selectedJointId={selectedJoint?.id}
      measurement={authoredDriver && poseDriverReadout?.instanceId === instanceId && poseDriverReadout.revision === instance.revision
        ? poseDriverReadout.value : undefined}
      disabled={stale || instance.frozen || selections.length !== 1}
      holdDisabled={drivenPoseControls?.has(modelPoseDriverControlPath(instanceId, 'hold'))}
      holdPositionDisabled={drivenPoseControls?.has(modelPoseDriverControlPath(instanceId, 'holdPosition'))}
      onChange={changePoseDriver} onCapture={captureDriverJoint} />
  const manualSkeletonControls = rigTask === 'skeleton' ? <ModelManualSkeletonTools
    tools={manualRig} disabled={stale || !!loopTool.draft || nativeRigPreview.active || importedSkin.preview.active} /> : undefined
  const authoredRigBones = manualRig.rig?.bones ?? nativeSkin?.bones ?? importedSkin.base?.bones
  const boneDeletion = !rigTask || stale || loopTool.draft || manualRig.draft || manualRig.picking || manualRig.restPending
    || nativeRigPreview.active || importedSkin.preview.active || draft.isTransactionActive() || !authoredRigBones
    || (nativeRigObject ? !nativeRigEnabled : !manualRig.rig && !importedRigEnabled) ? undefined : {
      bones: authoredRigBones,
      scope: manualRig.rig?.id ?? nativeRigObject?.id ?? importedSkin.scope ?? '',
      remove(boneId: string) {
        if (manualRig.rig || nativeRigObject) manualRig.deleteBone(boneId)
        else if (importedSkin.base) importedSkin.edit(removeNativeSkinBoneBranch(importedSkin.base, boneId), 'Delete Bone')
      },
    }
  /** Export only this primitive at its evaluated shape. Its original
   * modifier stack and the editor's source assets remain in the draft. */
  const readNativeFaceSource = () => {
    if (!nativeRigObject || !nativeRigEnabled || !primary?.exportGlb || draft.isTransactionActive())
      throw Error('Finish the active edit and select an unlocked mesh.')
    const basis = draft.getCommittedScene()
    const {id:nodeId,name} = nativeRigObject
    const isolated = filterModelRenderTarget(data,{mode:'only',instanceId:PRIMITIVE_SELECTION_INSTANCE,nodeId,name},primary.inventory)
    return {source:{name,capture:()=>primary.exportGlb!(isolated,512,512,lookup,[])},current:()=>
      basis===draft.getCommittedScene() && !draft.isTransactionActive() && main.getRevision()===session.revision && !session.document.aborted}
  }
  const renderTaskInspector = nativeRigObject && rigTask ? () => <>
    {rigTask==='pose' && <section className="grid gap-2 p-3 text-xs" aria-label="Native face tools">
      {lookAtLauncher}
      <div role="group" aria-label="Rig tool" className="flex gap-2">
        <button type="button" className={detailButton} aria-pressed={rigTool!=='face'} onClick={()=>setRigTool('motion')}>Motion Rig</button>
        <button type="button" className={detailButton} aria-pressed={rigTool==='face'} onClick={()=>setRigTool('face')}>Face Rig</button>
      </div>
      {rigTool==='face' && <ModelFaceGeometry key={nativeRigObject.id} readSource={readNativeFaceSource}
        disabled={!nativeRigEnabled || nativeRigPreview.active || manualRigPending || !primary?.exportGlb}/>}
    </section>}
    {(rigTask!=='pose' || rigTool!=='face') && <ModelNativeRigWorkspace
    data={data} object={nativeRigObject} task={rigTask} boneId={activeNativeBone ?? nativeBoneId} onBone={setNativeBoneId}
    disabled={!nativeRigEnabled} preview={manualRig.poseSource ? { ...nativeRigPreview, value: manualRig.poseSource } : nativeRigPreview}
    onStage={nativeRigPreview.update} onAdd={editNativeSkin} moveError={rigTask === 'pose' ? manualRig.issue : undefined}
    testPose={skinTest.controls} manualControls={manualSkeletonControls}
    onRemove={() => editNativeSkin(null)} loopTool={rigTask === 'skeleton' ? loopTool : undefined} weightPaint={rigTask === 'weights' ? {
      enabled: weightPaintEnabled, brush: weightBrush, onEnabled: setPaintingWeights, onBrush: setWeightBrush,
      previewActive: nativeRigPreview.active,
      onLock: locked => {
        if (!nativeSkin || !activeWeightBone || nativeRigPreview.active) return
        const locks = new Set(nativeSkin.lockedBoneIds)
        if (locked) { locks.add(activeWeightBone.id); setPaintingWeights(false) }
        else locks.delete(activeWeightBone.id)
        editNativeSkin({ ...nativeSkin, lockedBoneIds: Array.from(locks) })
      },
    } : undefined} />}</>
    : rigTask === 'weights' ? () => instance && selectedResource?.inventory ?
      <ModelImportedWeights key={instanceId+instance.revision} inventory={selectedResource.inventory} instance={instance}
        disabled={stale||!!instance.frozen||instance.visible===false} apply={editSkinRange}/> :
      <p className="p-3 text-xs">Select a native mesh or a model with an imported skeleton.</p>
    : rigTask ? () => <>{manualSkeletonControls}<ModelRigInspector joint={selectedJoint} parent={rigNodes.find(node => node.id === selectedJoint?.parentId)?.name}
    joints={rigNodes.filter(node => node.kind === 'Bone').length + (importedSkin.source?.bones.length ?? 0)}>
    {rigTask === 'pose' && lookAtLauncher}
    {importedTarget && <fieldset disabled={!importedRigEnabled} className="min-w-0 space-y-2" data-model-command-preview>
      {rigTask === 'pose' && manualRig.issue && <p role="alert" className="text-amber-200">{manualRig.issue}</p>}
      {rigTask === 'skeleton' && <>
        {rigMeshes && rigMeshes.length > 1 && <label>GLB mesh<select className="block w-full bg-slate-800" value={rigMesh?.id}
          onChange={event => { if (importedRigOwner) setRigMeshChoice({ owner: importedRigOwner, id: event.target.value }) }}>
          {rigMeshes.map(mesh => <option key={mesh.id} value={mesh.id}>{mesh.id} · {mesh.triangleCount} triangles</option>)}
        </select></label>}
        {importedRestMesh ? <ModelLoopChainControls tool={loopTool} imported /> : <p>This GLB primitive has no supported bind mesh.</p>}
      </>}
      {!loopTool.draft && importedSkin.source && activeImportedBone && <ModelNativeFkHelpers source={importedSkin.source} boneId={activeImportedBone}
        onBone={setNativeBoneId} onEdit={importedSkin.edit} onStage={importedSkin.preview.update} pending={importedSkin.preview.active} />}
      {importedSkin.preview.active && <div className="flex flex-wrap gap-2">
        {importedSkin.preview.error && <p role="alert">{importedSkin.preview.error}</p>}
        <button type="button" disabled={!!importedSkin.preview.error} onClick={importedSkin.preview.commit}>Commit rig</button>
        <button type="button" onClick={importedSkin.preview.cancel}>Cancel rig</button>
      </div>}
    </fieldset>}
    <ModelRigTools task={rigTask} tool={rigTool} onTool={setRigTool} data={inspectorData} instanceId={instanceId} nodes={rigNodes}
      faceInventory={selectedResource?.inventory && !selectedResource.isExplicitEmptyScene &&
        <>
          <ModelFaceGeometry key={instanceId+selectedResource.inventory.revision} readSource={instance ? ()=>readCharacterSource(true) : undefined}
            host={{instanceId,model,wires,face:instance?.face,save:editFace}}
            disabled={stale || manualRigPending || !!activeRigPreview?.face || !!instance?.frozen} />
          <ModelFaceInventory data={model.authoredModel} inventory={selectedResource.inventory} instanceId={instanceId}
            timeMs={model.playback.currentTimeMs} />
        </>}
      joint={selectedJoint} preview={activeRigPreview} onReset={() => setRigPreview(undefined)} eligibleTargets={rigTargets} onChange={change}
      onSaveIk={editRigIk} onTestFace={testFace} onSaveFace={editFace} disabled={stale}
      onPreview={update => {
        if (!rigRevision) return
        setRigPreview(current => update(current?.instanceId === instanceId && current.revision === rigRevision
          ? current : { instanceId, revision: rigRevision, rotations: {}, morphWeights: {} }))
      }} />
    {rigTask==='pose' && authoredIk && <FootContacts key={instanceId+authoredIk.tipId} ik={authoredIk}
      props={inspectorData.modeling?.objects??[]} save={editRigIk} timeMs={model.playback.currentTimeMs}/>}
    {rigTask === 'pose' && <ModelCharacterPackagePanel key={instanceId}
      name={characterReady ? session.layer.name : undefined}
      readSource={characterReady ? readCharacterSource : undefined}
      duplicate={characterReady && !manualRigPending && !group.reason ? () => openCloneOptions() : undefined}
      disabled={stale || manualRigPending || !!activeRigPreview || !!instance?.frozen} />}
    {rigTask === 'pose' && characterPoseControls}
    {poseDriverControls}
  </ModelRigInspector></> : taskInspector[workspace]
  const commandMesh = editObject && objectMeshSnapshot(editObject)
  const elementTransferReason = editSelection?.mode === 'element' && editObject ? meshTransferReason(data, editObject) : undefined
  const attachSources = editSelection?.mode === 'element' && editObject && !elementTransferReason
    ? (data.modeling?.objects ?? []).filter(source => source.id !== editObject.id && !meshTransferReason(data, source)
      && (editObject.renderable !== false) === (source.renderable !== false)) : []
  const elementAvailability = { attachSources, transferReason: elementTransferReason }
  const meshCommandOptions = editSelection && commandMesh ? {
    mesh: commandMesh, elements: elementAvailability, hasComponents: editSelection.mode !== 'object' && polyComponentIds(commandMesh, editSelection.mode).length > 0,
    onSelectAll: selectAllComponents, onEdgePattern: selectEdgePattern, onSelectionStep: stepComponentSelection,
    onSelectionCommand: runMeshSelection, onClear: () => selectPoly([], 'replace'), onTool: startMeshTool,
  } : undefined
  const meshSections = editSelection && meshCommandOptions ? modelMeshCommandSections(editSelection, meshCommandOptions) : []
  const modelingContext = workspace === 'modeling' ? {
    activeObject: activeSelectionName, meshSections, editingLocked: stale || extrusion.active || polyTools.active || modifierTool.active, unavailable: meshEditReason(selectedNativeMesh, selections.length), onSelectComponent: changeEditMode,
    duplicateReason: group.reason, onDuplicate: () => duplicateObjects(selections), onCloneOptions:()=>openCloneOptions(),
    onRepeatBatch:()=>duplicateObjects(selections,undefined,true),
    onCopyDrag:(offset:CopySteps['offset'],cloneMode:ModelObjectCloneMode)=>setCopySteps(old=>({...defaultCopySteps,count:old.count,offset,cloneMode})),
    referenceCloneReason: referenceCloneReason(selections), onReferenceClone: () => duplicateObjects(selections, 'reference'),
    mirrorReason: mirrorReason(selections), onMirror: mirrorObjects,
    arrayReason: arrayReason(selections), arrayObjectIds: selections.map(target => target.nodeId), onArray: arrayObjects,
    onEdit: (editing: boolean) => editing ? enterMeshEdit(selectedPrimitive, selections.length) : setEditSelection(null),
  } : undefined
  const modelingMenu = desktop && modelingContext
    ? modelingToolSections(modelingContext, editSelection, modelingMaterials, assignSelectedFaceMaterial) : undefined
  const selectEverything = editorMenuAction('Select All', editSelection ? selectAllComponents : selectAll, menuBlocked)
  const clearSelection = editorMenuAction('Clear Selection', () => editSelection ? selectPoly([], 'replace') : select(undefined), menuBlocked)
  const clone = editorMenuAction('Clone', () => duplicateObjects(selections), menuBlocked || !!editSelection || !!group.reason)
  const openCloneOptions=(targets: readonly ModelSelection[]=selections)=>{
    const targetGroup=copySelection(targets)
    if (menuBlocked||manualRigPending||editSelection||targetGroup.reason) return
    if(targets!==selections)selectMany(targets,'replace')
    if(workspace!=='modeling')openPanel('modeling','viewport')
    objectToolsSession.open('clone',targetGroup.ids.length)
    openModelingPanel(MODELING_OBJECT_TOOL_PANEL)
  }
  const cloneOptions={...editorMenuAction('Clone options…',()=>openCloneOptions(),menuBlocked||!!editSelection||!!group.reason),shortcut:'⇧⌘D'}
  const array = editorMenuAction('Array…', () => requestDuplication('array'), menuBlocked || !!editSelection || !!arrayReason(selections))
  const mirror = editorMenuAction('Mirror…', () => requestDuplication('mirror'), menuBlocked || !!editSelection || !!mirrorReason(selections))
  /** Restore a completed output as editable settings in a single scene edit.
   * Archived outputs stay intact and a new capture starts only on Render. */
  const recallRenderSettings = (job: DesktopRenderJob) => {
    if (menuBlocked || draft.isTransactionActive() || job.state !== 'completed') return
    const { renderer: _renderer, ...render } = job.settings
    const savedCamera = job.cameraId && data.sceneObjects?.objects.find(object => object.id === job.cameraId
      && object.kind === 'camera' && object.renderable !== false)
    const note = job.shots ? undefined : job.cameraId ? (!savedCamera ? 'The saved camera is unavailable. Choose an output camera.' : undefined)
      : 'Settings restored. This older output uses the current render camera.'
    change({ ...data, render, renderEnvironment: job.environment ?? undefined })
    if (job.target) select({ instanceId: job.target.instanceId, nodeId: job.target.nodeId })
    setSelectedJobId(job.id)
    setToolbarRenderRequest(undefined)
    setRenderRecall({ job, note })
    setRenderReview(false)
    openPanel('render', 'properties')
  }
  /** Start the existing render producer after its destination is mounted. */
  const startToolbarRender = () => {
    if (!renderScope || measurementBlocked || menuBlocked) return
    openPanel('render', 'properties')
    const request = { consume: () => setToolbarRenderRequest(current => current === request ? undefined : current) }
    setToolbarRenderRequest(request)
  }
  const releaseRender = renderScope && activeSceneCamera(data) && primary?.exportGlb && !measurementBlocked && !menuBlocked
  const toolbarActions: ModelToolbarActions = {
    selectAll: selectEverything, clear: clearSelection, clone:cloneOptions, array, mirror,
    undo: { onSelect: draft.undo, disabled: menuBlocked || !draft.canUndo },
    redo: { onSelect: draft.redo, disabled: menuBlocked || !draft.canRedo },
    isolate: { onSelect: () => setIsolatedKeys(current => current ? undefined : Array.from(selected.selectedIds)),
      disabled: menuBlocked || (!selections.length && !isolatedKeys), current: !!isolatedKeys },
    editMesh: { onSelect: () => {
      if (editSelection) setEditSelection(null)
      else { openPanel('modeling', 'viewport'); enterMeshEdit(selectedPrimitive, selections.length) }
    }, disabled: measurementBlocked || (!editSelection && !!meshEditReason(selectedPrimitive, selections.length)), current: !!editSelection },
    material: { onSelect: () => openPanel('material', 'material-graph'), disabled: menuBlocked },
    renderSettings: { onSelect: () => openPanel('render', 'properties'), disabled: menuBlocked },
    render: { onSelect: startToolbarRender, disabled: !releaseRender,
      disabledReason: !releaseRender ? 'Choose an output camera and finish the current edit.' : undefined },
    renderQueue: { onSelect: () => openPanel('render', 'viewport'),
      disabled: menuBlocked || !renderScope },
  }
  const quickAppearance: ModelQuickAppearanceContent | undefined = editSelection && editSelection.mode !== 'object' &&
    editSelection.ids.length > 0 && quickAppearanceProfile.preferences.enabled ? {
      commands: quickAppearanceProfile.preferences.commands[editSelection.mode],
      actions: meshSections.flatMap(section => section.items), softSelectionControls,
      activeControls: extrusion.active ? <ModelExtrudeControls data={data} tool={extrusion} />
        : polyTools.active ? <ModelPolyToolControls data={data} tool={polyTools} attachSources={elementAvailability?.attachSources} /> : undefined,
    } : undefined
  const meshSelectionCommands = meshSections.find(section => section.label === 'Selection')?.items
    .filter(item => item.id !== 'select-all' && item.id !== 'clear-selection') ?? []
  const editSections = [{ label: 'Selection', items: [
    selectEverything, clearSelection, clone, cloneOptions,
    ...meshSelectionCommands.map(item => ({ ...item, disabled: menuBlocked || item.disabled })),
    editorMenuAction('Delete Objects', deleteSelected, menuBlocked || !!editSelection || !!selectedSceneTargetKey || !selections.length),
  ] }, ...meshSections.filter(section => section.label === 'Geometry').map(section => ({
    ...section, items: section.items.map(item => ({ ...item, disabled: menuBlocked || item.disabled })),
  }))]
  // The modeling viewport already owns these commands under Tools. Other
  // workspaces route to the same operations by opening the modeling pane.
  const duplicationTools = !editSelection ? [
    editorMenuAction('Reference Clone', () => duplicateObjects(selections, 'reference'), menuBlocked || !!referenceCloneReason(selections)),
    editorMenuAction('Line Clone…', () => requestDuplication('line'), menuBlocked || !!arrayReason(selections)), array, mirror,
  ] : []
  const toolboxSections = duplicationTools.length ? [...editSections, { label: 'Duplication', items: duplicationTools }] : editSections
  const snapPanel = {
    state: viewportLayout, measurement: modelMeasurement(data), defaults: viewportDefaults,
    onDefaultsChange: updateViewportDefaults, onMeasurementChange: changeMeasurement,
    disabled: viewportSourceDisabled, sceneGridDisabled: measurementBlocked || menuBlocked, creationOwner,
  }
  const objectToolPanel = activeObjectTool==='clone'?
    <ModelClonePanel continuous={continuous} setContinuous={setContinuous} settings={copySettings} update={setCopySteps} capacity={group.capacity} imported={group.kind==='instance'}
      width={group.ids.length} reference={allowReference} reason={menuBlocked?'Finish the current edit first.':group.reason}
      onApply={()=>duplicateObjects(selections,copySettings.cloneMode,true)} onClose={closeObjectTools}/> : activeObjectTool && (activeObjectTool === 'mirror'
    ? <ModelObjectMirrorTool data={duplicationData} objectIds={modelingContext?.arrayObjectIds ?? []}
        settings={objectToolsSession.mirrorSettings} setSettings={objectToolsSession.setMirrorSettings}
        onClose={closeObjectTools} onApply={mirrorObjects} onPreview={objectToolsSession.setMirrorPreview} />
    : <ModelObjectArrayTool key={activeObjectTool} data={duplicationData} objectIds={modelingContext?.arrayObjectIds ?? []}
        disabled={menuBlocked ? 'Finish the current edit first.' : modelingContext?.arrayReason}
        settings={objectToolsSession.arraySettings} setSettings={objectToolsSession.setArraySettings}
        plane={objectToolsSession.linePlane} setPlane={objectToolsSession.setLinePlane}
        tool={activeObjectTool} onClose={closeObjectTools} onApply={arrayObjects} onPreview={objectToolsSession.setArrayPreview}
        line={{ ...objectToolsSession.line, arm: (plane, onSpan) => {
          openPanel('modeling', 'viewport')
          objectToolsSession.line.arm(plane, onSpan)
        } }} />)
  const registry = makeRegistry([
    { id: MODELING_OBJECT_TOOL_PANEL, title: activeObjectTool ? modelObjectToolLabels[activeObjectTool] : 'Object Tools',
      render: () => <div className="min-h-0 flex-1 overflow-auto">{objectToolPanel}</div> },
    { id: MODELING_SNAP_PANEL, title: '3D Snap Settings', render: () => <ModelSnapPanel {...snapPanel} docked /> },
    { id: MODELING_TOOLBOX_PANEL, title: 'Modeling Toolbox', render: () => <ModelToolbox sections={toolboxSections} /> },
    { id: 'atlas', title: 'UV Layout', render: () => <ModelUvAtlas layout={uvLayout} mesh={uvMesh} imported={importedUv} channel={displayedChannel} pointId={uvPointId}
      selectedFaces={projection.selected} topology={displayedTopology} selection={uvSelection} actions={uvAtlasActions}
      transformOwner={projectionScope ? { scope: projectionScope, basis: draft.getCommittedScene(),
        sample: projection.transform.drag, cancel: projection.transform.cancelDrag, dragging: projection.transform.dragging,
        error: projection.transform.error } : undefined}
      joinPreview={projection.join.pending ? { label: projection.join.pending.kind === 'stitch' ? 'Stitch' : 'Weld',
        apply: projection.apply, cancel: projection.cancel } : undefined}
      pinPreview={projection.live.state ? { apply: projection.apply } : undefined}
      live={uvDisabled ? undefined : projection.live} brush={uvDisabled ? undefined : projection.brush} pack={projection.pack.result} qualityColors={qualityColors} display={uvAtlasDisplay}
      texture={{ asset: atlasTexture, embedded: atlasEmbedded, visible: uvTextureVisible, toggle: () => setUvTextureVisible(show => !show) }}
      textureControls={uvTextureControls(true)}
      viewTile={uvAtlasTile} onViewTile={setUvViewTile}
      activeQuad={projection.quadFlow.visible ? projection.quadFlow.activeFace : undefined}
      onSelect={uvTopology && !uvDisabled && !projection.data ? (ids, mode) => {
        uvSelection.select('atlas', ids, mode)
        if (uvSelection.mode === 'point' && uvChannel && ids[0] && mode !== 'subtract') selectUvChannel(uvChannel.id, ids[0])
      } : undefined}
      onPoint={id => uvChannel && !projection.data && selectUvChannel(uvChannel.id, id)} /> },
    { id: 'texture-image', title: 'Texture Preview', render: () => <ModelTexturePreviewDock tile={textureTile} tiles={textureTileIds}
      imageStrip={<ModelTexturePreviewStrip items={uvPreviewItems} resource={selectedResource} disabled={uvTexturesDisabled} />}
      onTile={tile => { setUvViewTile(tile); setTextureDisplay('set') }}>
      {activeReprojection
        ? <ModelTextureReprojectionPreview view={activeReprojection} onApply={applyReprojection} onCancel={() => setReprojection(undefined)} />
        : activeBakePreview
        ? <ModelTextureBakePreview view={activeBakePreview} targetName={activeObject ?? 'Mesh'}
          onApply={output => changeMeshBake(activeBakePreview.result.aoPixels ? 'aoMap' : 'normalMap', false, output)} onClose={() => setBakePreview(undefined)} />
        : activeUvReference
        ? <ModelTexturePreview asset={activeUvReference} />
        : !savedReprojection && showPaintPreview && textureSet
        ? <ModelTexturePaintPreview key={`${textureSet.id}:${texturePort}:${textureTile}`} set={textureSet} port={texturePort}
          tile={textureTile} resolution={textureTiles[textureTile]} linked={linkedPreview}
          maskLayer={editingTextureMask ? textureLayer : undefined} faceIds={faceIds}
          paint={texturePaintOwner && !polygonFillMode ? { id: texturePaintOwner, basis: textureBasis, brush: textureBrush, report: model.setError,
            commit: commitTextureStroke } : undefined} />
        : <ModelTexturePreview resource={selectedResource}
          index={textureDisplay === 'embedded' ? selectedTexture : activeUvEmbedded?.index ?? selectedTexture}
          linked={activeUvEmbedded && !linkedTexture ? undefined : linkedPreview} />}
    </ModelTexturePreviewDock> },
    { id: 'materials', title: 'Material Slots', render: () => <div className={styles.modelPanelScroll}>
      <ModelMaterialSlots target={activeObject} slots={materialSlots} active={activeSlot?.id} native={!!selectedPrimitive}
        uv={materialUvFields.length && selectedNode && selections.length === 1 ? { fields: materialUvFields, channels: materialUvChannels,
          disabled: stale || instance?.frozen || instance?.nodes[selectedNode.id]?.frozen, bind: updateMaterialUv } : undefined}
        onSelect={id => { materialEditor.follow(); setMaterialId(id) }} />
    </div> },
    { id: 'material-graph', title: 'Material Graph', closable: false, render: () => <ModelMaterialNodes {...materialEditorProps} focusPort={materialFocusPort} /> },
    { id: 'simulation-graph', title: 'Particle Graph', render: () => <ModelSimulationPanel model={model} runtime={simulation} onChange={change} disabled={stale} surface="graph" /> },
    { id: 'simulation-bake', title: 'Jobs & Bake', render: () => <div className={styles.modelPanelScroll}>
      <ModelParticleBakePanel bake={particleBake} disabled={stale}
        ownerName={data.simulation?.systems.find(item => item.id === particleBake.systemId)?.name}
        onPreview={timeMs => { model.playback.handlePause(); model.playback.handleSeek(timeMs) }} />
    </div> },
    { id: 'skeleton', title: 'Skeleton', render: () => <div className={styles.modelPanelScroll}>
      <ModelRigSkeleton target={manualRig.rig?.name ?? nativeRigObject?.name ?? (importedTarget ? selectedNode?.name : undefined) ?? instance?.name ?? session.layer.name}
        nodes={manualRig.rig ? nativeBoneNodes(manualRig.rig) : nativeRigObject ? nativeSkin ? nativeBoneNodes(nativeSkin) : [] : importedSkin.source ? [...rigNodes, ...nativeBoneNodes(importedSkin.source)] : rigNodes}
        active={manualRig.rig ? manualRig.activeBoneId : nativeRigObject ? activeNativeBone : activeImportedBone ?? selectedJoint?.id}
        emptyMessage={rigTask === 'skeleton' ? 'Choose Add Bone in the Inspector to draw a chain.' : undefined}
        deletion={boneDeletion}
        onSelect={nodeId => {
          if (manualRig.viewport?.handles.some(handle => handle.boneId === nodeId)) manualRig.select(`${nodeId}:head`)
          else if (nativeRigObject || importedSkin.source?.bones.some(bone => bone.id === nodeId)) setNativeBoneId(nodeId)
          else select({ instanceId, nodeId }, 'replace', true)
        }} />
    </div> },
    { id: 'explorer', title: 'Scene Explorer', render: () => <div className={styles.modelPanelScroll}>
      <ModelSceneExplorer name={session.layer.name} data={data} primary={primary} lookup={lookup}
        sceneSelected={workspace === 'modeling' && scenePlacementSelected} onSelectScene={workspace === 'modeling' ? () => {
          if (draft.isTransactionActive()) return
          setEditSelection(null); select(undefined); setScenePlacementSelected(true)
        } : undefined}
        selectedKeys={selected.selectedIds} isolatedKeys={manualRig.picking ? undefined : isolatedKeySet}
        isolationActive={!manualRig.picking && isolatedKeys !== undefined}
        sceneTargetKey={selectedSceneTargetKey} onSceneTargetSelect={selectSceneTarget}
        onSelect={(target, mode) => {
          if (manualRig.picking) {
            if (target) manualRig.viewport?.linkTarget(target)
          } else select(target, mode, true)
        }} onSelectMany={rigTask && !manualRig.picking ? selectManyFromUser : undefined} onSelectAll={selectAll} onDeleteSelected={deleteSelected}
        onOpenContextMenu={(item, x, y, anchor) => openContextMenu(item.selection, item.visibility, x, y, item, anchor)}
        renameRequest={renameRequest} onRename={(target, name) => {
          if (stale) { setRenameRequest(null); return }
          try { const next = renameModelSceneObject(data, target, name, primary?.inventory); if (next !== data) change(next) }
          catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
          setRenameRequest(null)
        }} onCancelRename={() => setRenameRequest(null)}
        onMaterial={() => { materialEditor.follow(); setEditSelection(null); setWorkspace('material') }} onToggleIsolation={toggleIsolation}
        onChange={change} onRemove={remove} disabled={stale || creationOwner !== undefined} />
    </div> },
    { id: 'viewport', title: workspace === 'render' ? 'Render View' : '3D Viewport', closable: false,
      render: () => <div className="relative flex h-full min-h-0 min-w-0 flex-col">
      {workspace === 'render' && <div className={renderStyles.renderViewModes} role="group" aria-label="Render view">
        <button type="button" className={renderStyles.button} aria-pressed={!renderReview} onClick={() => setRenderReview(false)}>Scene View</button>
        {renderScope && <button type="button" className={renderStyles.button} aria-pressed={renderReview} onClick={() => setRenderReview(true)}>Render Queue</button>}
      </div>}
      {workspace === 'render' && renderReview && renderScope ? <ModelRenderQueue scope={renderScope} jobs={renderOutputs.jobs} job={previewOutput}
          frame={previewOutput ? selectedFrames.get(previewOutput.id) ?? 1 : 1} loading={renderOutputs.loading} error={renderOutputs.error}
          onSelect={setSelectedJobId} onFrame={frame => { if (previewOutput) selectFrame(previewOutput.id, frame) }}
          onExport={() => { if (previewOutput?.state === 'completed') exportOutput(previewOutput.id) }} onRerender={recallRenderSettings} /> : <>
      {inMotion && model.autoKey && model.timeline && !model.crossfade && <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-40 border border-red-500" />}
      <div className="min-h-0 min-w-0 flex-1"><ModelViewportLayout key={viewportStorageKey}
      state={viewportLayout} rig={workspace === 'rig'}>
      {(pane, onPaneChange, controls, index) => <ModelViewport desktop={desktop} toolsHost={toolsHost} model={model} resource={primary} lookup={lookup}
        onActiveView={rememberActiveViewportView}
        defaults={viewportDefaults} onDefaultsChange={updateViewportDefaults} initialProjection={initialCamera.projection}
        toolbarBindings={toolbarBindings} quickAppearance={quickAppearance} selection={uvwWorkspace ? uvViewportIsolation[0] : selection}
        selections={uvwWorkspace ? uvViewportIsolation : selections} isolated={uvwWorkspace ? uvViewportIsolation : manualRig.picking ? undefined : rigViewportIsolation ?? isolated}
        sceneFrameRequest={workspace === 'modeling' && sceneObjectToFrame ? { id: sceneObjectToFrame, complete: () => setSceneObjectToFrame(undefined) } : undefined}
        sceneTargetSelected={!!selectedSceneTargetKey}
        onScenePivotSelect={pivot => {
          if (pivot === 'position') setSceneTargetKey(undefined)
          else if (selected.primaryId) selectSceneTarget(selected.primaryId)
        }}
        desktopSceneTools={{ label: 'Scene', items: [
          ...(!modelingContext ? duplicationTools : []),
          editorMenuAction('Scene Explorer', () => openPanel(workspace, 'explorer'), menuBlocked),
          editorMenuAction('Object Properties', () => { openPanel('modeling', 'properties'); setPropertiesTab('object') }, menuBlocked || !selection),
          editorMenuAction(isolatedKeys ? 'Exit Isolation' : 'Isolate Selection', toggleIsolation, menuBlocked || !selections.length && !isolatedKeys),
        ] }}
        onSelect={selectFromUser} onSelectMany={selectManyFromUser} onSelectAll={selectAll} onDeleteSelected={deleteSelected}
        editSelection={loopTool.editSelection ?? editSelection ?? undefined}
        softSelection={loopTool.draft ? undefined : softSelection}
        onEditPick={loopTool.draft ? loopTool.pick : selectPoly}
        meshInteraction={loopTool.draft ? undefined : meshInteraction}
        animationOverlays={inMotion ? { paths: motionPaths, ghost: motionGhost } : undefined}
        onExitEditMode={loopTool.draft ? loopTool.cancel : () => setEditSelection(null)}
        onOpenMeshContextMenu={openMeshContextMenu} onSelectAllComponents={selectAllComponents}
        modelingContext={modelingContext} modelingMenu={modelingMenu} duplicationRequest={activeDuplicationRequest} objectToolsSession={objectToolsSession} onOpenObjectTool={openObjectTool}
        onOpenSnap={() => openModelingPanel(MODELING_SNAP_PANEL)}
        materialMenu={() => materialAssignmentsView()} onMaterial={() => { materialEditor.follow(); openPanel('material', 'materials') }} onRender={() => openPanel('render', 'properties')}
        onOpenContextMenu={(target, x, y, anchor, actions) => openContextMenu(target, undefined, x, y, undefined, anchor, actions)}
        pane={pane} onPaneChange={onPaneChange} controls={controls} index={index} workspace={workspace} sourceDisabled={creationOwner !== undefined && creationOwner !== index || viewportSourceDisabled || !!previewSequence} uvPreview={modifierTool.data ?? importedUvMapPreview ?? polyTools.data ?? extrusion.data ?? projection.data} uvSelection={uvViewportSelection}
        sequencePreview={previewSequence && sequencePose ? { cameraId: previewSequence.cameraId, data: sequencePose } : undefined}
        emitterEditor={particleTask ? simulation : undefined} uvChecker={uvChecker}
        uvGizmo={modifierUvGizmo ?? (projectionScope && projection.frame.space === 'gizmo' ? { frame: projection.frame, options: projection.options,
          onFrame: uvDisabled || projection.blocked ? undefined : projection.onFrame,
        } : undefined)}
        textureFacePick={textureFacePick}
        textureDrop={!viewportSourceDisabled && projectTextures.length ? {
          assets: projectTextures, onDrop: setAssignmentBaseColor,
          onMiss: () => model.setError('Drop the image onto an editable mesh surface.'),
        } : undefined}
        surfacePaint={showTextureSet && !polygonFillMode && surfaceBrush.enabled && texturePaintOwner && surfaceTarget ? {
          id: texturePaintOwner, basis: textureBasis, target: surfaceTarget, brush: { ...textureBrush, diameter: surfaceBrush.diameter },
          tiles: textureTileIds, commit: commitTextureStroke,
        } : undefined}
        contextLabel={activeSelectionName}
        rigView={!!rigTask}
        onPoseDriverMeasurement={index === 0 && rigTask === 'pose' && authoredDriver ? reportPoseDriver : undefined}
        manualRig={loopTool.draft ? undefined : manualRig.viewport}
        rigInstanceId={nativeRigObject ? nativeSkin || loopPreview ? PRIMITIVE_SELECTION_INSTANCE : undefined
          : rigTask && (importedSkin.source || loopPreview || rigNodes.some(node => node.kind === 'Bone')) ? instanceId : undefined}
        nativeRig={nativeRigObject && (nativeSkin || loopPreview) ? { objectId: nativeRigObject.id, activeBone: activeNativeBone,
          data: loopRestFrame ?? skinTest.data ?? boneDragFrame ?? nativeRigFrame, draftBones: loopPreview ? loopTool.draft?.boneIds : undefined,
          onHelper: loopTool.draft || rigTask === 'weights' || !nativeRigEnabled ? undefined : setNativeBoneId }
          : importedTarget && (loopTool.draft || importedSkin.source) ? {
            imported: { target: importedTarget, source: loopPreview ?? manualRig.poseSource ?? importedSkin.source, rest: !!loopTool.draft },
            loopMesh: importedRestMesh?.guide, loopEdges: loopTool.candidates, data: boneDragFrame ?? importedSkin.frame, activeBone: activeImportedBone,
            draftBones: loopPreview ? loopTool.draft?.boneIds : undefined,
            onHelper: loopTool.draft || !importedRigEnabled ? undefined : setNativeBoneId,
          } : undefined}
        rigPreview={activeRigPreview}
        weightPaint={weightTool}
        addAssets={addAssets} candidate={candidate} onCandidate={setCandidate}
        canAddPrimitive={!stale && !!primary?.inventory && (data.modeling?.objects.length ?? 0) + (data.shapes?.objects.length ?? 0) < MAX_PRIMITIVE_OBJECTS}
        canAddModel={!stale && !!primary?.inventory && Object.keys(data.content?.instances ?? { primary: true }).length < modelLimits.instances}
        canAddSceneObject={!stale && (data.sceneObjects?.objects.length ?? 0) < 64}
        onAddCamera={(projection, camera) => {
          const id = `camera_${crypto.randomUUID().replaceAll('-', '')}`
          const count = data.sceneObjects?.objects.filter(object => object.kind === 'camera').length ?? 0
          change(addSceneObject(data, cameraFromView(id, { ...camera, projection }, `Camera ${count + 1}`)))
          select({ instanceId: SCENE_OBJECT_SELECTION_INSTANCE, nodeId: id })
          setSceneObjectToFrame(id)
          if (!inMotion && workspace !== 'render') setWorkspace('modeling')
        }}
        onAddLight={(lightType, camera) => {
          const id = `light_${crypto.randomUUID().replaceAll('-', '')}`
          const light = withSceneLightType({ id, name: `${lightType[0].toUpperCase()}${lightType.slice(1)} Light`, kind: 'light',
            position: { x: camera.targetX + 3, y: camera.targetY + 5, z: camera.targetZ + 4 },
            target: { x: camera.targetX, y: camera.targetY, z: camera.targetZ }, color: '#ffffff', intensity: 3, shadows: false }, lightType)
          change(addSceneObject(data, light))
          select({ instanceId: SCENE_OBJECT_SELECTION_INSTANCE, nodeId: id })
          setSceneObjectToFrame(id)
          setWorkspace('modeling')
        }}
        onCreationActive={active => setCreationOwner(current => active ? index : current === index ? undefined : current)}
        onCreated={target => {
          if(target.nodeId===MODEL_INSTANCE_NODE_ID){
            select(target)
            if(isolatedKeys)setIsolatedKeys(keys=>[...(keys??[]),modelSelectionKey(target)])
          }else selectCreatedObjects([target.nodeId])
          setWorkspace('modeling')
        }}
        onAddModel={assetId => {
          if (!primary?.inventory) throw new Error('3D scene is still preparing.')
          const resource = lookup(assetId)
          if (!resource?.inventory || resource.isExplicitEmptyScene) throw new Error('Choose a prepared 3D model.')
          const base = withModelContent(data, primary.inventory), id = `part_${crypto.randomUUID().replaceAll('-', '')}`
          if (Object.keys(base.content!.instances).length >= modelLimits.instances) throw new Error('This scene has reached its model slot limit.')
          const instance = contentInstance(assetId, resource.inventory, draft.scene.assets.find(asset => asset.id === assetId)?.name)
          instance.position.x = primary.isExplicitEmptyScene ? 0 : 1.5
          change({ ...base, content: { ...base.content!, instances: { ...base.content!.instances, [id]: instance } } })
          select(resource.inventory.nodes[0] ? { instanceId: id, nodeId: resource.inventory.nodes[0].id } : undefined); setWorkspace('modeling')
        }}
        outputAspect={outputWidth / outputHeight}
        onMeasurementChange={changeMeasurement} onUseView={selectedView => {
          const active = data.sceneObjects?.activeCameraId
          if (active) change(updateSceneObject(data, active, object => object.kind === 'camera'
            ? { ...object, ...cameraFromView(object.id, selectedView, object.name) } : object))
          else {
            const id = `camera_${crypto.randomUUID().replaceAll('-', '')}`
            change(addSceneObject(data, cameraFromView(id, selectedView))); select({ instanceId: SCENE_OBJECT_SELECTION_INSTANCE, nodeId: id })
          }
        }} />}
      </ModelViewportLayout></div>
      {((workspace === 'rig' && !rigViewportIsolation?.length && !manualRig.picking && !manualRig.draft && !manualRig.rig)
        || (workspace === 'uv' && !uvChannel)) && <ModelViewportSelectionPrompt workspace={workspace}
        onOpenExplorer={() => openPanel(workspace, 'explorer')} />}
      {inMotion && <ModelAnimationTransport model={model} paths={motionPaths} ghost={motionGhost}
        onPaths={() => setMotionPaths(value => !value)} onGhost={() => setMotionGhost(value => !value)} />}
      {particleTask && <ModelSimulationTransport model={model} runtime={simulation} />}
    </>}
    </div> },
    { id: MODEL_LOOK_AT_PANEL, title: 'Look At', keepMounted: true, render: () => <div className={styles.modelPanelScroll}>
      <ModelWireFieldContext.Provider value={wires}>
        <ModelAnimationKeyProvider value={keyActions}>{lookAtPanel}</ModelAnimationKeyProvider>
      </ModelWireFieldContext.Provider>
    </div> },
    { id: MODEL_WIRE_PANEL, title: 'Wire Parameters', render: () => <div className={styles.modelPanelScroll}>
      <ModelWirePanel key={wires.request.revision} data={wires.data} targetHint={wires.request.target}
        disabled={wires.disabled} unavailableTargets={wires.unavailableTargets} onSave={wires.save} onRemove={wires.remove} />
    </div> },
    { id: 'properties', title: workspace === 'render' ? 'Properties' : workspace === 'material' ? 'Node Properties' : 'Inspector', render: () => {
      const previewActive = extrusion.active || polyTools.active || modifierTool.active || !!importedUvMapPreview
      if (workspace === 'render') return <ModelAnimationKeyProvider value={keyActions}>
        <ModelRenderPanel data={data} resource={primary} lookup={lookup} onChange={change} disabled={stale}
          selectedMaterial={renderMaterial && activeSlot ? {
            contactTarget: activeImportedSlot && selectedNode && instance
              ? { instanceId, nodeId: selectedNode.id, slotId: activeSlot.id } : undefined,
            name: renderMaterial.title, slotId: activeSlot.id, surface: renderMaterial.surface.toon,
            blocked: materialBlocked || paintingTexture || manualRigPending || previewActive,
            openOutput: () => {
              materialEditor.follow()
              setMaterialNode({ target: renderMaterial.keyRoot, node: { kind: 'output' } })
              openPanel('material', 'material-graph')
            },
          } : undefined}
          prepareRenderCapture={prepareRenderCapture} renderTimeMs={model.playback.currentTimeMs}
          projectName={session.layer.name} durationMs={Math.max(model.durationMs,
            ...(data.simulation?.systems ?? []).map(system => system.source.settings.durationSeconds * 1000))}
          onAddCameraFromView={() => {
            if (stale || draft.isTransactionActive() || data.sceneObjects?.objects.some(object => object.kind === 'camera')
              || (data.sceneObjects?.objects.length ?? 0) >= 64) return
            const view = activeViewportView.current ?? initialCamera
            const id = `camera_${crypto.randomUUID().replaceAll('-', '')}`
            try { change(addSceneObject(data, cameraFromView(id, view, 'Camera 1'))) }
            catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
          }}
          cameraControls={(() => {
            const camera = activeSceneCamera(data)
            return camera && <ModelSceneObjectInspector data={data} object={camera} onChange={change} />
          })()}
          onFrameFromView={() => {
            const camera = activeSceneCamera(data), view = activeViewportView.current
            if (!camera || !view || stale || draft.isTransactionActive()) return
            change(updateSceneObject(data, camera.id, object => ({ ...object, ...cameraFromView(camera.id, view, camera.name) })))
            setRenderReview(false)
          }}
          onCameraChange={() => setRenderReview(false)}
          sceneSettings={<>
            {!!groups.length && <SchemaPanel layer={model.previewLayer} groups={groups} onLayerChange={model.updateLayer}
              disabledReason={schema => detailDrivenReason(session.source, session.layer, schema.path)} />}
            {selectedSceneObject ? <ModelSceneObjectInspector data={data} object={selectedSceneObject} onChange={change} />
              : <ModelSceneControls data={data} resource={primary} selection={selection} onChange={change} workspace="render" />}
          </>}
          production={renderScope ? {
            scope: renderScope, revision: draft.getRevision(), timeMs: model.playback.currentTimeMs, name: session.layer.name,
            cameraId: activeSceneCamera(data)?.id,
            selectedModel: selection && (selection.instanceId === PRIMITIVE_SELECTION_INSTANCE
              ? !!data.modeling?.objects.find(object => object.id === selection.nodeId)
              : !!data.content?.instances[selection.instanceId] || selection.instanceId === 'primary'
                && !!primary?.inventory && !primary.isExplicitEmptyScene)
              ? { ...selection, name: selection.instanceId === PRIMITIVE_SELECTION_INSTANCE ? activeSelectionName ?? 'Model'
                : data.content?.instances[selection.instanceId]?.name ?? activeSelectionName ?? 'Model' } : undefined,
            onChooseModel: () => openPanel('render', 'explorer'),
            recall: renderRecall,
            previewVisible: !renderReview,
            onSequencePreview: showRenderSequenceSample,
            boxShots:data.boxShots,
            onBoxShots:boxShots=>model.change('Set live 2D camera cuts',scene=>{
              const layer=scene.layers[0]
              const {boxShots:old,...base}=layer.model3d!
              return {...scene,layers:[{...layer,model3d:boxShots?{...base,boxShots}:base}]}
            }),
            durationMs: Math.max(
              model.timeline || Object.values(data.content?.instances ?? {}).some(instance => instance.native) ? model.durationMs : 0,
              ...(data.simulation?.systems ?? []).map(system => system.source.settings.durationSeconds * 1000),
            ),
            onReview: reviewOutput, startRequest: toolbarRenderRequest,
            prepareCapture: prepareRenderCapture,
          } : undefined} />
      </ModelAnimationKeyProvider>
      if (workspace === 'export') return <ModelExportWorkspace data={data} resource={primary} lookup={lookup} name={session.layer.name}
        width={outputWidth} height={outputHeight} disabled={stale} scope={renderScope} />
      if (particleTask) return <div className={styles.modelPanelScroll}>
        <ModelSimulationPanel model={model} runtime={simulation} bake={particleBake} onChange={change} disabled={stale} surface="inspector" />
      </div>
      if (workspace === 'simulation') return <div className={styles.modelPanelScroll}>
        <header className={styles.modelInspectorTarget}>
          <h2>{MODEL_SIMULATION_TASKS.find(task => task.id === simulationTask)?.label}</h2>
          <p>{activeSelectionName ?? 'No object selected'}</p>
        </header>
        <p className="px-3 py-2 text-xs text-slate-300">{simulationTask === 'cloth'
          ? '3D cloth and sewing authoring is planned for a later build.'
          : '3D rigid body and fracture authoring is planned for a later build.'}</p>
      </div>
      const importedUvAvailable = workspace === 'modeling' && selectedNode && selectedResource?.inventory?.uvMeshes?.[selectedNode.id]?.length
        && selections.length === 1 && !instance?.frozen && !instance?.nodes[selectedNode.id]?.frozen
      const meshInspector = workspace === 'modeling' && (!!selectedPrimitive || !!importedUvAvailable)
      const controls = <ModelWireFieldContext.Provider value={wires}>
        <ModelAnimationKeyProvider value={keyActions}><fieldset disabled={stale || creationOwner !== undefined} className="flex flex-col gap-3 min-w-0">
          {workspace === 'modeling' && selectedPrimitive && propertiesTab === 'modifiers' ? <>
            <ModelModifierStackPanel key={selectedPrimitive.id} data={data} object={selectedPrimitive} selection={editSelection} tool={modifierTool}
              onUvGizmoChange={setNativeUvGizmo} onMeshMode={changeEditMode}
              objectArray={objectArray} splineSources={main.scene.layers.filter(layer => layer.type === 'spline' && !!layer.spline)} />
          </> : importedUvAvailable && selectedNode && instance && selectedResource?.inventory && propertiesTab === 'modifiers'
            ? <ModelImportedUvMapPanel key={JSON.stringify([instanceId, selectedNode.id, instance.revision])}
              source={inspectorData} instanceId={instanceId} nodeId={selectedNode.id} instance={instance}
              inventory={selectedResource.inventory} measure={modelMeasurement(data)} resource={selectedResource} primary={primary} lookup={lookup}
              onPreview={setImportedUvMapPreview} onGizmoChange={setImportedUvGizmo} onApply={applyImportedUvMaps} />
            : workspace === 'modeling' && selectedPrimitive && editSelection?.objectId === selectedPrimitive.id ? <>
            <ModelEditPolyPanel data={data} object={selectedPrimitive} selection={editSelection} extrusion={extrusion} polyTools={polyTools} elements={elementAvailability}
              softSelectionControls={softSelectionControls}
              onConvert={() => {
                try {
                  const next = convertPrimitiveToEditable(data, selectedPrimitive.id, editSelection.sourceFingerprint)
                  change(next)
                  setEditSelection({ ...editSelection, sourceFingerprint: topologyFingerprint(objectMeshSnapshot(next.modeling!.objects.find(object => object.id === selectedPrimitive.id)!)) })
                } catch (failure) { model.setError(failure instanceof Error ? failure.message : String(failure)) }
              }} onXray={xray => setEditSelection({ ...editSelection, xray })}
              onIgnoreBackfacing={ignoreBackfacing => setEditSelection({ ...editSelection, ignoreBackfacing })}
              onMode={changeEditMode} onEdgePattern={selectEdgePattern} onSelectionStep={stepComponentSelection} onExit={() => setEditSelection(null)}
              selectionQueries={{ vertexMatch, onVertexMatch: setVertexMatch, faceAngle: faceSelectionAngle, onFaceAngle: setFaceSelectionAngle, onCommand: runMeshSelection }}
              onTool={startMeshTool} onSelectAll={selectAllComponents} onClear={() => selectPoly([], 'replace')}
              onFaceMaterial={assignSelectedFaceMaterial} />
          </> : <>
          {!!groups.length && <SchemaPanel layer={model.previewLayer} groups={groups} onLayerChange={model.updateLayer}
            disabledReason={schema => detailDrivenReason(session.source, session.layer, schema.path)} />}
          {(workspace === 'animation' || workspace === 'modeling' && scenePlacementSelected) && <ModelScenePlacementInspector data={data} onChange={change} />}
          {workspace === 'animation' && !data.sceneObjects?.objects.some(object => object.kind === 'camera') && <ModelCameraInspector data={data} onChange={change} />}
          {workspace === 'animation' && <ModelBaseLightingInspector data={data} onChange={change} />}
          {inMotion && instance && selection?.instanceId === instanceId && <>
            <ModelAnimatedRigControls instance={instance} instanceId={instanceId} model={model} />
            {characterPoseControls}
          </>}
          {(workspace === 'modeling' || workspace === 'animation') && lookAtLauncher}
          {selectedSceneObject && <ModelSceneObjectInspector data={data} object={selectedSceneObject} onChange={change} />}
          {selectedShape && workspace === 'modeling' ? <ModelShapeInspector data={data} object={selectedShape} onChange={change} /> : selectedNativeMesh && (workspace === 'modeling' || workspace === 'animation')
            ? <ModelPrimitiveInspector data={data} object={selectedNativeMesh} onChange={change} />
            : !selectedSceneObject && !(workspace === 'modeling' && scenePlacementSelected) && <ModelNodeInspector data={inspectorData} resource={selectedResource} selection={selection} onChange={change} workspace={workspace === 'animation' ? 'animation' : 'modeling'} />}
          {selection && !selectedSceneObject && workspace !== 'material' && <ModelWorldDimensions data={data} selection={selection}
            measurement={selectedWorldMeasurement}
            inventory={primary?.inventory} onChange={change} />}
          {workspace !== 'material' && !selectedSceneObject && <ModelSceneControls data={data} resource={selectedResource} selection={selection} onChange={change} workspace={workspace} />}
          </>}
      </fieldset></ModelAnimationKeyProvider></ModelWireFieldContext.Provider>
      return <div className={styles.modelPanelScroll}>
        {renderTaskInspector ? renderTaskInspector() : <>
          {workspace === 'modeling' ? <header className={styles.modelInspectorTarget}>
            <h2>{activeSelectionName ?? 'No object selected'}</h2>
            {selections.length > 1 && <p>{selections.length} objects selected</p>}
            {selection && <p>{selectedShape ? 'Shape' : editSelection ? 'Edit Mesh' : selectedSceneObject?.kind === 'camera' ? 'Camera' : selectedSceneObject?.kind === 'light' ? 'Light' : selectedSceneObject?.kind === 'point' ? 'Point helper' : selectedNativeMesh?.referenceOf ? 'Reference Clone' : selectedPrimitive ? 'Primitive' : selectedAssembly ? 'Imported model' : 'Model node'}</p>}
            <div className="flex flex-wrap gap-2">
              {selectedPrimitive && !editSelection && !meshEditReason(selectedPrimitive, selections.length) && <button type="button" className={styles.workspaceTab}
                disabled={previewActive} onClick={() => enterMeshEdit(selectedPrimitive, selections.length)}>Edit Mesh</button>}
              {selections.length === 1 && activeMaterial && <button type="button" className={styles.workspaceTab} disabled={previewActive}
                onClick={() => { materialEditor.follow(); setWorkspace('material') }}>Edit material</button>}
            </div>
          </header> : <h2 className="mb-3 text-sm">{workspace === 'animation' && activeObject ? activeObject : modelWorkspaces.find(item => item.id === workspace)!.label}</h2>}
          {meshInspector ? <ModelMeshInspectorTabs value={propertiesTab} onChange={setPropertiesTab} editing={!!editSelection}
            locked={previewActive}>{controls}</ModelMeshInspectorTabs> : controls}
        </>}
      </div>
    } },
    { id: 'timeline', title: animationLayout === 'combined' ? 'Timeline' : MODEL_ANIMATION_LAYOUTS[animationLayout],
      render: () => <fieldset disabled={stale} className="h-full min-h-0 overflow-hidden bg-[#0b1220]">
      <ModelContentTimeline content={content} model={model} selection={selection} selectionName={activeObject} onSelectObject={target => select(target, 'replace', true)}
        viewRequest={activePanelRequest} initialView={animationLayout === 'combined' ? 'timeline' : animationLayout}
        inventory={primary?.isExplicitEmptyScene ? undefined : primary?.inventory} />
    </fieldset> },
    { id: 'curve-editor', title: 'Curve Editor', render: () => <fieldset disabled={stale || !model.timeline}
      className="h-full min-h-0 overflow-hidden bg-[#0b1220]"><ModelCurveEditor model={model} selection={selection} /></fieldset> },
  ])
  /** Keep workspace navigation inside the 3D detail keyboard scope, including
   * mounted panels whose native window has its own document. */
  const switchWorkspace = (next: ModelWorkspace) => {
    if (paintingTexture || stale || draft.isTransactionActive()) return false
    if (next !== workspace && manualRigPending) {
      model.setError('Finish or cancel the current rig edit before switching workspaces.')
      return false
    }
    if (next !== 'modeling') setEditSelection(null)
    if (next !== 'animation') model.endCrossfade()
    setPanelRequest(undefined)
    if (next === 'export' && renderScope) { openExport(); return true }
    if (next === 'render' && next !== workspace) setRenderReview(false)
    setWorkspace(next)
    return true
  }
  const dismissModelError = useCallback(() => model.setError(null), [model.setError])
  if (paintingTexture && onLinkedTextureChange) return null
  return <DetailWorkspaceShell desktop={desktop} session={session} main={main} draft={draft} dirty={model.dirty} draftError={model.error ?? modelLoadError}
    onDismissDraftError={model.error ? dismissModelError : undefined} clipMode nestedEditor={paintingTexture} onApplied={onApplied ? () => {
      const applied = content.model(draft.getCommittedScene())
      onApplied(captureModelViewport(applied, lookup(applied.assetId), lookup))
    } : undefined}
    fileSections={[{ label: 'Export', items: [
      editorMenuAction('Export 3D file…', () => showSceneExport(true), menuBlocked),
    ] }]}
    editSections={editSections}
    onShortcut={event => {
      if(!event.defaultPrevented && (event.metaKey||event.ctrlKey) && !(event.altKey&&event.shiftKey) && (event.key.toLowerCase()==='d'||event.code==='KeyD') &&
         workspace==='modeling' && !editSelection && !(event.target as HTMLElement).closest?.('input,textarea,select,[contenteditable="true"],[role="dialog"],dialog')){
        event.preventDefault();event.stopPropagation()
        // Auto-repeat is opt-in, tied to this dock, and never driven by
        // a timer that can outlive focus, a key release or a closed scene.
        const now=performance.now()
        if(menuBlocked||event.repeat&&(!continuous||activeObjectTool!=='clone'||event.shiftKey||now-lastCopyTime.current<350))return
        lastCopyTime.current=now
        if(event.altKey&&copySteps.count>group.capacity)return
        if(event.shiftKey) openCloneOptions()
        else duplicateObjects(selections,undefined,event.altKey)
        return
      }
      if (event.defaultPrevented || !event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
      if ((event.target as HTMLElement).closest?.('input, textarea, select:not([data-model-workspace-chooser]), [contenteditable="true"], [role="dialog"]')) return
      const next = modelWorkspaceForShortcut(event.key)
      if (!next || !('shortcut' in next)) return
      event.preventDefault()
      event.stopPropagation()
      if (event.repeat || stale || draft.isTransactionActive()) return
      const document = event.currentTarget.ownerDocument
      const source = (event.target as HTMLElement).ownerDocument
      if (source !== document) document.defaultView?.focus()
      if (switchWorkspace(next.id)) {
        if (next.shortcut === '3') openPanel('uv', 'properties')
        setWorkspaceShortcut({ key: next.shortcut })
      }
    }}
    focus={focused} onFocusChange={setFocused} onEscape={() => { if (manualRig.draft || manualRig.picking || manualRig.restPending) { manualRig.cancel(); return true } if (loopTool.draft) { loopTool.cancel(); return true } if (modifierTool.active) { modifierTool.cancel(); return true } if (extrusion.active) { extrusion.cancel(); return true } if (polyTools.active) { polyTools.cancel(); return true } if (!editSelection) return false; setEditSelection(null); return true }} onClose={onClose}>
    {desktop && <ModelDesktopSettings workspace={workspace} sections={[
      { id: 'toolbars', content: <ModelToolbarSettings profile={toolbarProfile} /> },
      { id: 'meshQuickAppearance', content: <ModelQuickAppearanceSettings profile={quickAppearanceProfile} /> },
      ...(workspace === 'modeling' ? [{ id: 'snap' as const, content: <ModelSnapPanel {...snapPanel} /> }] : []),
    ]} />}
    {desktop && <ModelDetailDesktopSettings workspace={workspace} blocked={menuBlocked} onOpen={openPanel}
      rigAvailable={selections.length === 1 && (!!selectedPrimitive || !!selectedNode && !!instance)} units={<>
        <ModelMeasurementControls settings={modelMeasurement(data)} onChange={changeMeasurement} disabled={measurementBlocked || menuBlocked} />
        {selection && selectedWorldMeasurement?.instance && <fieldset disabled={measurementBlocked || menuBlocked}>
          <ModelWorldDimensions key={modelSelectionKey(selection)} data={data} selection={selection} measurement={selectedWorldMeasurement}
            inventory={primary?.inventory} onChange={next => { if (!measurementBlocked && !draft.isTransactionActive()) change(next) }} />
        </fieldset>}
      </>} />}
    {desktop && <ModelDesktopWorkspaceMenus open={openPanel} openLookAt={openLookAt} openWires={wires.open} editMesh={() => {
      enterMeshEdit(selectedPrimitive, selections.length)
      openPanel('modeling', 'properties')
    }} inspectModifiers={inspectModifiers} addModifier={type => {
      if (modifierTool.add(type)) inspectModifiers()
    }} blocked={menuBlocked} objectArray={objectArray} meshDisabled={menuBlocked || !!meshEditReason(selectedPrimitive, selections.length)}
      addDisabled={menuBlocked || !!meshEditReason(selectedPrimitive, selections.length) || (selectedPrimitive?.modifierStack?.modifiers.length ?? 0) >= 32} />}
    <ModelWorkspaceNavigation workspace={workspace} simulationAvailable={simulationAvailable} onWorkspace={switchWorkspace} locked={paintingTexture}
      shortcutRequest={workspaceShortcut} />
    {workspace === 'modeling' && <ModelEditingToolbar onToolsHost={setToolsHost}
      commands={toolbarProfile.mainToolbar.commands} actions={toolbarActions} bindings={toolbarBindings}
      components={editSelection ? editSections.filter(section => section.items.length > 0) : undefined}
      onDock={dockEdge => {
        setFocused(false)
        setPanelRequest({ workspace: 'modeling', panel: MODELING_TOOLBOX_PANEL, dockEdge })
      }} />}
    {rigTask && !focused && <ModelAnimationTasks task={rigTask} onTask={next => {
      if (manualRigPending) model.setError('Finish or cancel the current rig edit before switching tasks.')
      else setAnimationTask(next)
    }} />}
    {MODEL_SIMULATION_DYNAMICS_VISIBLE && workspace === 'simulation' && !focused && <ModelSimulationTasks id={simulationPanelId} task={simulationTask} disabled={stale}
      onTask={next => {
        if (next === simulationTask || draft.isTransactionActive()) return
        setPanelRequest(undefined)
        setSimulationTask(next)
      }} />}
    {inMotion && !focused && <div className="flex shrink-0 items-center gap-2 border-b border-slate-700 px-3 py-1.5 text-xs">
      <label className="flex items-center gap-2">Layout <select value={animationLayout} onChange={event => {
        setPanelRequest(undefined)
        chooseAnimationLayout(readModelAnimationLayout(event.target.value))
      }} className="min-h-8 rounded border border-slate-600 bg-slate-800 px-2 text-slate-100">
        {Object.entries(MODEL_ANIMATION_LAYOUTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
      </select></label>
    </div>}
    <div className={styles.modelWorkspaceSurface} role={MODEL_SIMULATION_DYNAMICS_VISIBLE && workspace === 'simulation' && !focused ? 'tabpanel' : undefined}
      id={MODEL_SIMULATION_DYNAMICS_VISIBLE && workspace === 'simulation' && !focused ? simulationPanelId : undefined}
      aria-labelledby={MODEL_SIMULATION_DYNAMICS_VISIBLE && workspace === 'simulation' && !focused ? `${simulationPanelId}-${simulationTask}` : undefined}>
      {linkedTextureEditor ?? (workspace === 'export' && output && !exportPanel.detached ? exportPanel.dock
        : <ModelToolbarDock profile={toolbarProfile} bindings={toolbarBindings} actions={toolbarActions}><ModelPanelDock key={inMotion ? `${workspace}:${animationLayout}` : workspace === 'simulation' ? `${workspace}:${simulationTask}` : workspace} registry={registry}
        focused={focused} layout={workspace} workspace={workspace} objectToolOpen={!!activeObjectTool} onPanelClosed={id => { if (id === MODELING_OBJECT_TOOL_PANEL) closeObjectTools() }} animationLayout={animationLayout} simulationTask={simulationTask} desktop={desktop}
        panelRequest={activePanelRequest} revealViewport={workspace === 'render' ? revealRenderViewport : undefined} /></ModelToolbarDock>)}
    </div>
    {output && (exportPanel.detached || workspace === 'export') && exportPanel.render(
      <ModelExportComposition key={JSON.stringify(output.scope)} output={output}
        onRerender={job=>{exportPanel.close();recallRenderSettings(job)}} />, () => { setDockExport(true); setWorkspace('export') },
        () => { setDockExport(false); setWorkspace('render') })}
    {sceneExport && <ModelSceneExportDialog data={data} resource={primary} lookup={lookup} name={session.layer.name}
      width={outputWidth} height={outputHeight} disabled={stale} scope={renderScope} onClose={() => showSceneExport(false)} />}
    {menu && <PanelOwnerDocument.Provider value={menu.anchor?.ownerDocument ?? null}>
    {menu.kind === 'mesh' && editSelection?.objectId === menu.objectId && meshCommandOptions && !stale && <ContextMenu
      x={menu.x} y={menu.y} autoFocus onClose={closeMenu}
      items={buildModelMeshContextMenu(editSelection, {
        ...meshCommandOptions, view: menu.actions?.view,
        onMode: changeEditMode, onExit: () => setEditSelection(null), onEditMaterial: () => { materialEditor.follow(); openPanel('material', 'material-graph') },
      })} />}
    {contextMenu && <ContextMenu x={contextMenu.x} y={contextMenu.y} autoFocus={!!contextMenu.anchor} onClose={closeMenu}
      items={buildModelSceneContextMenu({
        selectionCount: contextSelections.length, selectableCount: visibleTargets.length,
        removableCount: contextTargets.primitiveIds.length + contextTargets.instanceIds.length + (contextTargets.sceneObjectIds?.length ?? 0),
        isolationActive: isolatedKeys !== undefined, sourceDisabled: stale, visibility: contextMenu.visibility,
        view: contextMenu.actions?.view, arrayReason: arrayReason(contextSelections),
        onArray: contextMenu.actions?.openArray && (() => contextMenu.actions?.openArray?.('array')),
        onMirror: contextMenu.actions?.openMirror, mirrorReason: mirrorReason(contextSelections),
        onLineClone: contextMenu.actions?.openArray && (() => contextMenu.actions?.openArray?.('line')),
        duplicateReason: copySelection(contextSelections).reason, onDuplicate: () => duplicateObjects(contextSelections), onCloneOptions:()=>openCloneOptions(contextSelections),
        onReferenceClone: () => duplicateObjects(contextSelections, 'reference'),
        referenceCloneReason: referenceCloneReason(contextSelections),
        deleteReason: primitiveReferenceRemovalReason(data.modeling?.objects ?? [], new Set(contextTargets.primitiveIds)),
        editModeReason: meshEditReason(editTarget, meshMenuTargetCount), editing: !!editSelection && editSelection.objectId === editTarget?.id,
        material: contextMaterialSlot ? { implicit: contextMaterialSlot.implicit, reason: contextMaterialSlot.reason,
          onCreateAndAssign: () => openContextMaterial('create'), onAssign: () => openContextMaterial('assign'),
          onEdit: () => openContextMaterial('edit') } : undefined,
        onEditMode: () => {
          if (editSelection && editSelection.objectId === editTarget?.id) { setEditSelection(null); return }
          enterMeshEdit(editTarget, meshMenuTargetCount)
        },
        onRename: contextMenu.rename ? () => setRenameRequest({ id: contextMenu.rename!.id, name: contextMenu.rename!.name }) : undefined,
        onSelectAll: selectAll, onClearSelection: () => select(), onToggleIsolation: () => setIsolatedKeys(current => current ? undefined : contextMenu.keys),
        onDelete: () => deleteTargets(contextTargets), onToggleFlag: (flag, value) => {
          if (contextMenu.visibility && !stale) change(setModelTreeFlag(data, contextMenu.visibility, flag, value, primary?.inventory))
        },
      })} />}
    </PanelOwnerDocument.Provider>}
  </DetailWorkspaceShell>
}
