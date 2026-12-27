import type { ModelViewportDisplay } from './viewportDisplay'
import type { SkinScreenVertex } from '../modeling/organic/nativeWeightBrush'
import type { Model3DData, Model3DResource } from '../types'
import type { ModelVector } from '../content/types'
import type { PolyProjection, PolySelectionMode } from '../modeling/poly/editSelection'
import type { ModelUvScreenFace } from './modelUvLayout'
import type { MeshBakeMode, TextureBakeMeshes } from '../texture/bake/textureBakeSource'
import type { ReprojectPort, TextureReprojectionSurface } from '../texture/reproject/textureReprojection'
import type { TextureFaceHit, TextureFaceIdDomain, TextureFaceIdSource } from '../texture/textureFaceIds'
import type { ModelTextureAssignment } from '../texture/modelTextureSets'
import type { ModelTextureImageLookup } from '../texture/modelTextureStackBinding'
import type { ModelRigPreview } from '../rig/modelRigPreview'
import type { ModelIkStatus } from '../rig/modelRigSource'
import type { ScreenBounds, TextureSurfaceFrame } from '../texture/textureSurfaceProjection'
import type { ModelAxis, ModelAxisBasis, ModelTransformSpace } from './modelTransformSpace'
import type { ModelCameraClipping } from '../source/modelSceneObjects'
export interface ModelSelection { instanceId: string; nodeId: string }
/** Exact editable mesh within a selected imported node, or a native primitive. */
export interface ModelUvFaceTarget extends ModelSelection { meshId?: string }
/** Synchronous editor paint preview for one mesh-local channel and UDIM tile,
 * or a repeating diagnostic checker for the same selected mesh and channel.
 * The caller owns the canvas and increments revision when its pixels change. */
export interface ModelUvTexturePreview {
  readonly target: ModelUvFaceTarget
  readonly uvChannelId: string
  readonly tile: number | 'checker'
  readonly image: HTMLCanvasElement
  readonly revision: number
}
/** The Texture Set's exact material-slot address and evaluated UV set. */
export interface ModelTextureSurfaceTarget extends ModelUvFaceTarget { slotId: string; uvSet: number; revision?: string }
/** Detached inspection camera. Roll is clockwise in screen space and defaults
 * to zero for old source; projection and orthographic height are view-local. */
export interface ModelViewCamera { yaw: number; pitch: number; roll?: number; distance: number; targetX: number; targetY: number; targetZ: number; fov: number; projection: 'perspective' | 'orthographic'; orthoHeight: number; clipping?: ModelCameraClipping }
/** Editor-only inspection state. Selection/isolation are view-local; helpers
 * never enter portable source, Undo history or raster output. */
export interface ModelInspection { polyXray?: boolean; polyIgnoreBackfacing?: boolean; polySnapMidpoints?: boolean; camera: ModelViewCamera; selection?: ModelSelection; selections?: readonly ModelSelection[]; isolated?: readonly ModelSelection[]; showGrid?: boolean; gridMode?: import('../measurement/gridSpacing').ModelGridMode; grid?: import('../measurement/modelMeasurement').ModelMeasurementSettings; clipNear?: number; clipFar?: number
  /** Camera guide aspect and the scene source whose own guide is hidden. */
  outputAspect?: number; viewedSceneObjectId?: string
  /** Optional editor-only display for a draw. */
  display?: ModelViewportDisplay
  /** Only standalone 3D panes opt into local WebGL preferences. */
  viewportGraphics?: ModelViewportGraphics
  vertexGizmoIds?: readonly string[]
  /** Editor-only orientation for the active transform handles. */
  transformSpace?: ModelTransformSpace
  /** Native object whose posed joints are projected into this editor viewport. */
  nativeRigObjectId?: string
  /** Revision-owned imported mesh and optional rest-only chain overlay. */
  importedRig?: { target: ModelUvFaceTarget; source?: import('../modeling/organic/nativeSkinSource').NativeSkinSource; rest?: boolean }
  rigPreview?: ModelRigPreview
  uvTexturePreview?: ModelUvTexturePreview
}
/** Context creation hints for the interactive WebGL2 viewport, outside project data. */
export interface ModelViewportGraphics {
  readonly powerPreference: WebGLPowerPreference
  readonly antialias: boolean
}

/** Original rendering policy, also used for all non-viewport output. */
export const DEFAULT_VIEWPORT_GRAPHICS: ModelViewportGraphics = { powerPreference: 'high-performance', antialias: true }

export interface ModelResourceLookup {
  (assetId: string): Model3DResource | undefined
  /** Borrowed exact frames from the existing document simulation owner. */
  readonly simulationFrames?: readonly import('../../particles/inspection').ParticleMeasurementFrame[]
  /** Borrowed project images from the same distinct media session. */
  imageForAsset?: ModelTextureImageLookup
  readonly requireTextureImages?: boolean
}
export interface ModelGizmo { origin: { x: number; y: number }; axes: Record<'x' | 'y' | 'z', { x: number; y: number }>; unitsPerHandle: Record<'x' | 'y' | 'z', number>; localUnitsPerPresentation: number
  /** Unit directions in the edited source and world spaces, frozen at acquisition. */
  sourceAxes?: ModelAxisBasis; worldAxes?: ModelAxisBasis; rotationAxes?: ModelAxisBasis; transformSpace?: ModelTransformSpace
  /** A coincident authored scale axis can be adjusted without introducing shear. */
  scaleAxes?: Partial<Record<ModelAxis, ModelAxis>>
  /** Projected selected-object radius in CSS pixels for editor-only rings. */
  screenRadius: number }
/** Borrowed source points in simulation metres. Results only contain viewport CSS geometry. */
export interface ModelEmitterProjectionInput {
  id: string
  center: import('../simulation/modelEmitterGeometry').EmitterPoint
  outline: import('../simulation/modelEmitterGeometry').EmitterOutline
  showGizmo: boolean
}
export interface ModelEmitterProjection {
  id: string
  origin?: ModelGizmo['origin']
  outline: readonly (readonly ModelGizmo['origin'][])[]
  gizmo?: ModelGizmo
}
/** Y-up world-axis bounds: width X, length Z, height Y. Values are physical
 * metres only for authored primitives or calibrated imported instances. */
export interface ModelWorldBounds { width: number; length: number; height: number; center: ModelVector }
export interface ModelWorldMeasurement { selected: ModelWorldBounds; instance?: ModelWorldBounds }
export interface ModelJointPoint { id: string; parentId?: string; x: number; y: number }
export interface ModelRigProjection { joints: readonly ModelJointPoint[]; fkHelpers?: readonly (ModelJointPoint & { name: string })[]; target?: { x: number; y: number }; pole?: { x: number; y: number }; ikStatus?: ModelIkStatus
  /** Solved angle in degrees and the normalized response after Hold. */
  limitedEyes?: readonly string[]
  poseDriverMeasurement?: { angleDegrees: number; position: number } }
/** Detached imported node position and parent basis at one sampled time. The
 * matrix is column-major from glTF parent-local units to scene-world space. */
export interface ModelImportedPositionFrame { world: ModelVector; parentToWorld: readonly number[]; editable: boolean }
/** No browser or Three ownership escapes this interface. Coordinates for pick
 * and gizmo use CSS box pixels, y down; model positions use glTF local units. */
export interface ModelInspector {
  pick(data: Model3DData, x: number, y: number, width: number, height: number, view: ModelInspection, resources?: ModelResourceLookup): ModelSelection | null
  selectRegion(data: Model3DData, region: import('../../selection/selectionGesture').SelectionRegion,
    containment: import('../../selection/canvasShapes').SelectionContainMode, width: number, height: number,
    view: ModelInspection, resources?: ModelResourceLookup): ModelSelection[]
  gizmo(data: Model3DData, width: number, height: number, view: ModelInspection, resources?: ModelResourceLookup): ModelGizmo | null
  /** Project editor-only simulation origins and guides through the configured scene root and camera. */
  projectEmitters?(data: Model3DData, emitters: readonly ModelEmitterProjectionInput[], width: number, height: number,
    view: ModelInspection, resources?: ModelResourceLookup): readonly ModelEmitterProjection[]
  /** Pick a point on visible native geometry or the simulation Y=0 plane, in model-local metres. */
  pickEmitterPoint?(data: Model3DData, x: number, y: number, width: number, height: number,
    view: ModelInspection, resources?: ModelResourceLookup): import('../simulation/modelEmitterGeometry').EmitterPoint | undefined
  measure(data: Model3DData, selection: ModelSelection, view: ModelInspection, resources?: ModelResourceLookup): ModelWorldMeasurement | null
  frame(data: Model3DData, view: ModelInspection, resources?: ModelResourceLookup): { target: ModelVector; distance: number; orthoHeight: number } | null
  /** Detached column-major affine matrix from parent-local to world metres. */
  pointParentMatrix?(data: Model3DData, ref: ModelSelection, resources?: ModelResourceLookup): readonly number[]
  /** Capture normalized local corrections for selected source keys, using the
   * sampled pose before those constraints. No authored state is changed. */
  captureLookAtOffsets?(data: Model3DData, sources: ReadonlySet<string>, resources?: ModelResourceLookup):
    ReadonlyMap<string, import('../../geometry/UnitQuaternion').UnitQuaternion>
  /** Seed a Point helper from sampled source pivot(s) and their signed local forward axis. */
  lookAtPoint?(data: Model3DData, sources: readonly ModelSelection[], axis: import('../links/modelLookAt').LookAtAxis,
    resources?: ModelResourceLookup): ModelVector
  /** Read the visible imported node's pose without configuring the viewport or drawing. */
  importedPositionFrame?(data: Model3DData, selection: ModelSelection, resources?: ModelResourceLookup): ModelImportedPositionFrame | undefined
  /** Borrow the evaluated model resources for one synchronous pose. Results
   * are detached world metres in binding order, independent of camera clipping. */
  jointSockets?(data: Model3DData, links: readonly import('../animation/jointLink').JointLink[],
    resources?: ModelResourceLookup,timeMs?:number): readonly { position: ModelVector; visible: boolean }[]
  /** Project visible joint origins of one imported instance into viewport CSS pixels. */
  projectJoint?(data:Model3DData,link:import('../animation/jointLink').JointLink,width:number,height:number,resources?:ModelResourceLookup,timeMs?:number):{x:number;y:number;visible:boolean}
  projectSkeleton?(data: Model3DData, instanceId: string, width: number, height: number, view: ModelInspection, resources?: ModelResourceLookup): ModelRigProjection
  /** Return the frontmost visible UV face of the active mesh under a CSS pixel. */
  pickUvFace?(data: Model3DData, target: ModelUvFaceTarget, x: number, y: number, width: number, height: number,
    view: ModelInspection, resources?: ModelResourceLookup): string | null
  /** Read detached face categories for the assigned mesh and channel. Guides
   * can request a bounded prefix; masks use the complete category domain. */
  textureFaceIds?(data: Model3DData, target: ModelTextureSurfaceTarget, resources?: ModelResourceLookup,
    options?: Parameters<TextureFaceIdSource['read']>[0]): TextureFaceIdDomain | undefined
  /** Resolve the visible triangle's actual editable source assignment for
   * a texture dropped in viewport CSS pixels. */
  pickTextureAssignment?(data: Model3DData, x: number, y: number, width: number, height: number,
    view: ModelInspection, resources?: ModelResourceLookup): ModelTextureAssignment | null
  /** Pick one visible face restricted to the Texture Set material slot. */
  pickTextureFace?(data: Model3DData, target: ModelTextureSurfaceTarget, x: number, y: number, width: number, height: number,
    view: ModelInspection, resources?: ModelResourceLookup): TextureFaceHit | null
  /** Borrow evaluated geometry once and detach a revision-checked cage pair. */
  captureTextureBake?(data: Model3DData, target: ModelTextureSurfaceTarget, source: ModelUvFaceTarget,
    resources?: ModelResourceLookup, mode?: MeshBakeMode): TextureBakeMeshes
  /** Capture both UV registrations of one evaluated material assignment. */
  captureTextureReprojection?(data: Model3DData, target: ModelTextureSurfaceTarget, destination: number, port: ReprojectPort,
    resources?: ModelResourceLookup): TextureReprojectionSurface
  /** Detach target and occluding triangles from the current inspected pose. */
  captureTextureSurface?(data: Model3DData, target: ModelTextureSurfaceTarget, width: number, height: number,
    bounds: ScreenBounds, view: ModelInspection, resources?: ModelResourceLookup): TextureSurfaceFrame | undefined
  /** Screen-space visible source vertices of an evaluated native Skin mesh. */
  captureSkinWeights?(data: Model3DData, objectId: string, width: number, height: number, view: ModelInspection,
    resources?: ModelResourceLookup): readonly SkinScreenVertex[]
  /** Project active-mesh faces for selection overlays and corner/edge picking. */
  projectUvFaces?(data: Model3DData, target: ModelUvFaceTarget, ids: readonly string[], width: number, height: number,
    view: ModelInspection, resources?: ModelResourceLookup): readonly ModelUvScreenFace[]
  /** Return a detached column-major mesh-local to scene-world transform. */
  uvWorldMatrix?(data: Model3DData, target: ModelUvFaceTarget, resources?: ModelResourceLookup): readonly number[] | undefined
  /** Logical component queries for a primitive or the active imported rig mesh. */
  poly?: {
    project(data: Model3DData, objectId: string, width: number, height: number, view: ModelInspection, resources?: ModelResourceLookup): PolyProjection | null
    pick(data: Model3DData, objectId: string, mode: PolySelectionMode, x: number, y: number, width: number, height: number, view: ModelInspection, resources?: ModelResourceLookup): string | null
    selectRegion(data: Model3DData, objectId: string, mode: PolySelectionMode, region: import('../../selection/selectionGesture').SelectionRegion,
      containment: import('../../selection/canvasShapes').SelectionContainMode, width: number, height: number, view: ModelInspection, resources?: ModelResourceLookup): string[]
  }
}
