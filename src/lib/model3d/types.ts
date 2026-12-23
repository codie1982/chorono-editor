/** Serializable first-slice 3D source. Angles are degrees; authored scene
 * placement/camera distances and primitive geometry use metres. An imported
 * bounding sphere is normalized to radius one until instance calibration.
 * The adapter retains original node transforms in a non-destructive framing group.
 * Native Three/WebGL objects never enter source, history or portable JSON. */
export interface Model3DData {
  /** v2 adds private clips; v3 adds revision-bound content; v4 adds authored primitives; v5 adds editable polygon bases. */
  shapes?: import('./modeling/creation/nativeShapeSource').NativeShapeSource
  version: 1 | 2 | 3 | 4 | 5 | 6
  content?: import('./content/types').ModelContent
  /** Optional scene-local constraints, evaluated after pose sampling. */
  lookAt?: import('./links/modelLookAt').ModelLookAtSource
  /** Scene-local numeric drivers, independent of imported model content. */
  wires?: import('./wiring/modelWireSource').ModelWireSource
  /** Unbound skeletons authored in the scene's placement-local coordinates. */
  rigSkeletons?: import('./rig/modelRigSkeletonSource').ModelRigSkeletons
  modeling?: import('./modeling/poly/primitiveSource').ModelModelingSource
  simulation?: import('./simulation/modelSimulation').ModelSimulationSource
  /** Authored editable texture inputs scoped to mesh material assignments. */
  textureSets?: import('./texture/modelTextureSets').ModelTextureSets
  /** Optional on older v4 files; first settings edit writes canonical metres. */
  measurement?: import('./measurement/modelMeasurement').ModelMeasurementSettings
  /** Optional render preset. Its GPU PBR appearance also travels with web scenes. */
  render?: import('./renderSettings/modelRenderSettings').ModelRenderSettings
  /** Optional final-render lighting. HDR bytes remain in the desktop project. */
  renderEnvironment?: import('./renderSettings/modelEnvironment').ModelEnvironment
  /** Optional live preference. Old scenes use GPU WebGL2. */
  realtimeEngine?: import('./renderSettings/modelRenderSettings').ModelRealtimeEngine
  /** Authored cameras and lights; absent in older files. */
  sceneObjects?: import('./source/modelSceneObjects').ModelSceneObjects
  /** Optional 2D box picture source. Legacy absence uses the active output camera. */
  /** Optional live, continuous camera cuts on the 2D box clock. */
  boxShots?: import('./animation/boxShots').BoxShots
  boxView?: import('./source/modelBoxView').ModelBoxView
  assetId: string
  position: { x: number; y: number; z: number }
  rotation: { x: number; y: number; z: number }
  scale: number
  /** Optional clockwise view roll; omitted legacy JSON is equivalent to 0°. */
  camera: { yaw: number; pitch: number; roll?: number; distance: number; targetX: number; targetY: number; targetZ: number; fov: number }
  lighting: { ambient: number; key: number }
  animation?: import('./animation/ModelContentAnimation').ModelContentAnimation
}
/** Borrowed prepared source; valid only while the media consumer holds its lease.
 * draw is synchronous and uses a shared bounded backend, never a playback clock. */
export interface Model3DResource {
  readonly bytes: number
  readonly inventory?: import('./content/types').ModelInventory
  /** Loader-confirmed explicit empty scene marker; no geometry is inferred
   * from an import that merely happens to have no inventory nodes. */
  readonly isExplicitEmptyScene?: boolean
  readonly inspector?: import('./inspection/types').ModelInspector
  /** Only callers providing live presentation may opt into the authored live engine. */
  draw(context: CanvasRenderingContext2D, data: Model3DData, width: number, height: number, resources?: import('./inspection/types').ModelResourceLookup,
    inspection?: import('./inspection/types').ModelInspection, allowClustered?: boolean, bakedFrame?: import('./character/bakedCharacter').BakedCharacterFrame): void
  /** Prepare a pose for an external camera/depth buffer. The caller owns the
   * placement lifetime and pins all source resources until disposal. */
  createPlacement?(data: Model3DData, resources?: import('./inspection/types').ModelResourceLookup): ModelPlacementView
  /** Bake one isolated imported character while the caller pins this resource. */
  bakeCharacter?(model: Model3DData, options: import('./character/bakeCharacter').CharacterBakeOptions): Promise<import('./character/bakedCharacter').BakedCharacter>
  /** Describe a decoded embedded image and the UV attribute used by its
   * native sampler. Valid only within the owner's current resource lease. */
  textureSource?(textureIndex: number): { width: number; height: number; uvSet: number; transformed?: boolean } | undefined
  /** Draw one decoded embedded image into the caller's pixel box, preserving aspect ratio.
   * Returns source dimensions for supported images. No image or texture ownership transfers. */
  drawTexturePreview?(context: CanvasRenderingContext2D, textureIndex: number, width: number, height: number): { width: number; height: number } | undefined
  /** Read bounded copies of the selected glTF node's UV sets in source UV coordinates. */
  /** Detached, unsampled UV0 triangles of all users of an imported material. */
  readFaceUvTriangles?(instance: import('./content/types').ModelContentInstance, materialId: string,
    headId: string, signal: AbortSignal): Promise<readonly import('./material/faceUvProtection').FaceUvTriangle[]>
  readUvLayouts?(nodeId: string): readonly import('./inspection/modelUvLayout').ModelUvLayout[]
  /** Read one revision-scoped mesh UV editor snapshot. The renderer keeps
   * ownership of original attributes and applies only the supplied UV edits. */
  readUvMesh?(nodeId: string, mesh: import('./uv/importedUvChannels').ImportedUvMesh,
    source?: import('./uv/importedUvChannels').ImportedUvSource): import('./inspection/modelUvLayout').ModelUvEditableMesh | undefined
  /** Borrow a bounded immutable logical GLB rest mesh within this lease. */
  readRigMesh?(nodeId: string, meshId: string): import('./modeling/organic/importedSkinSource').ImportedRigMesh | undefined
  realtimeStatus?(): import('./renderSettings/modelRenderSettings').ModelRealtimeStatus
  subscribeRealtime?(listener: () => void): () => void
  /** Inspect the same current output pose and material profile used by GLB. */
  inspectGlb?(data: Model3DData, width: number, height: number, resources?: import('./inspection/types').ModelResourceLookup): import('./render/modelGlbReport').ModelGlbReport
  /** Freeze the current authored output pose as a GLB. For final Render an
   * explicit baked frame list (including an empty list) replaces live particles.
   * The caller keeps all source leases until the operation resolves. */
  exportGlb?(data: Model3DData, width: number, height: number, resources?: import('./inspection/types').ModelResourceLookup,
    renderParticleFrames?: readonly import('../particles/inspection').ParticleMeasurementFrame[]): Promise<Uint8Array>
  dispose(): void
}

/** Mutable draw node, independent of every other instance of the same source. */
export interface ModelPlacementView {
  readonly root: import('three').Group
  dispose(): void
}
