import {sampleJointFlight} from '../animation/jointFlight'
import { applyModelLookAt } from '../links/applyModelLookAt'
import { IMPORTED_LOOP_PLANAR_DEVIATION } from '../modeling/organic/importedSkinSource'
import { importedMeshIn, importedRigTopology } from './importedRigTopology'
import { closedEdgeLoops } from '../modeling/poly/closedEdgeLoops'
import type { BakedCharacterFrame } from '../character/bakedCharacter'
import { captureSkinWeightVertices } from './captureSkinWeightVertices'
import { projectNativeSkeleton } from '../inspection/projectNativeSkeleton'
import { nativeSkinRecord } from '../modeling/organic/nativeRigState'
import type { NativeSkinSource } from '../modeling/organic/nativeSkinSource'
import { inspectModelTextureOutput } from './inspectModelTextureOutput'
import { projectModelGizmoAxes, projectOrientedModelGizmo } from '../inspection/projectModelGizmo'
import { ModelParticleView } from '../simulation/ModelParticleView'
import { createModelParticleRenderGeometry } from './modelParticleRenderGeometry'
import type { ParticleMeasurementFrame } from '@/lib/particles/inspection'
import { importedUvChannels } from '../uv/importedUvChannels'
import { DEFAULT_PRIMITIVE_UV_ID } from '../uv/primitiveUvChannels'
import { modelBakeFrames, modelBakeTargetKey } from './modelBakeTangents'
import { modelReprojectionKey } from './modelReprojectionBinding'
import type { ReprojectPort, TextureReprojectionSurface } from '../texture/reproject/textureReprojection'
import { NativeShapeScene } from '../modeling/creation/NativeShapeScene'
import { SHAPE_SELECTION_INSTANCE } from '../modeling/creation/nativeShapeSource'
import { nativeShapeGlbBlockers } from './modelGlbReport'
import { evaluatePolyObject } from '../modeling/poly/evaluatePolyObject'
import type { MeshBakeMode } from '../texture/bake/textureBakeSource'
import { requireModelCapacity } from '@/lib/resources/modelLimits'
import { AmbientLight, Box3, Box3Helper, Color, DirectionalLight, Group, Line, MathUtils, Mesh, MeshStandardMaterial, OrthographicCamera, PerspectiveCamera, Plane, Points, Raycaster, Scene, Vector2, Vector3, SkinnedMesh, WebGLRenderer, type Camera, type Material, type Object3D, type Texture } from 'three'
import { bakeNativeRestUvwTexture, type NativeRestUvwBakePlan } from './nativeRestUvwBake'
import { NATIVE_REST_UVW_ATTRIBUTE } from './nativeRestUvwMaterial'
import { nativeGlbGeometryNotes, inspectGlbMaterials, type GlbTextureNotice, type ModelGlbReport } from './modelGlbReport'
import { inspectGlbUvLayouts } from '../uv/pack/glbUvLayouts'
import { clone as cloneSkeleton } from 'three/addons/utils/SkeletonUtils.js'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import { rectInsideRect, rectIntersectsRect, rectInsideCircle, rectIntersectsCircle, rectInsidePolygon, rectIntersectsPolygon, type SelectionContainMode } from '../../selection/canvasShapes'
import type { SelectionRegion } from '../../selection/selectionGesture'
import type { Model3DData, Model3DResource } from '../types'
import { MODEL_INSTANCE_NODE_ID } from '../inspection/modelSelection'
import type { ModelEmitterProjection, ModelEmitterProjectionInput, ModelGizmo, ModelImportedPositionFrame, ModelInspection, ModelJointPoint, ModelResourceLookup, ModelRigProjection, ModelSelection, ModelTextureSurfaceTarget, ModelUvFaceTarget, ModelWorldBounds, ModelWorldMeasurement } from '../inspection/types'
import type { ModelContentInstance } from '../content/types'
import type { ModelRigGuidePoints } from './applyModelIk'
import type { ModelPreparedSource } from '../resources/modelInventory'
import { captureTextureBake } from './captureTextureBake'
import type { TextureFaceHit, TextureFaceIdSource } from '../texture/textureFaceIds'
import { importedTextureTopology, modelTextureFaceSource, nativeTextureTopology } from './modelTextureFaceSource'
import { modelTextureStackContext, type ModelTextureSampling } from '../texture/modelTextureStackBinding'
import type { ModelTextureAssignment } from '../texture/modelTextureSets'
import { ModelPose } from './ModelPose'
import { ModelInspectionGrid } from './ModelInspectionGrid'
import { ModelSelectionOutline } from './ModelSelectionOutline'
import { ModelViewportStyle } from './ModelViewportStyle'
import { utilityViewportDisplay } from '../inspection/viewportDisplay'
import { resolvePrimitiveReference } from '../modeling/poly/primitiveReference'
import { PrimitiveScene } from '../modeling/poly/PrimitiveScene'
import { PRIMITIVE_SELECTION_INSTANCE } from '../modeling/poly/primitiveSource'
import { PrimitivePolyView } from '../modeling/poly/PrimitivePolyView'
import type { PolyProjection, PolySelectionMode } from '../modeling/poly/editSelection'
import { isPunctualSceneLight, MODEL_CAMERA_CLIPPING_DEFAULTS, SCENE_OBJECT_SELECTION_INSTANCE, sceneShadowsEnabled } from '../source/modelSceneObjects'
import { ModelSceneObjectView } from './ModelSceneObjectView'
import { balancedPbrLighting, type LiveGpuPbrSettings } from '../renderSettings/modelRenderSettings'
import { modelBoxCamera } from '../source/modelBoxView'
import type { ModelUvScreenFace } from '../inspection/modelUvLayout'
import { projectModelUvFaces } from './projectModelUvFaces'
import { captureTextureSurface } from './captureTextureSurface'
import type { ScreenBounds } from '../texture/textureSurfaceProjection'
import type { ModelMeshMaterialSlots } from '../resources/indexModelMaterialSlots'

/** A bounded 3D world for one prepared owner. Up to eight imported source
 * slots and 16 authored primitives share a camera/light/depth buffer. Slots
 * retain no source leases themselves: callers
 * must pin every media dependency for the complete synchronous draw. Switching
 * a slot's resource disposes the old pose before allocating its replacement.
 */
export class ModelComposition {
  private readonly scene = new Scene()
  private readonly placement = new Group()
  private readonly ambient = new AmbientLight(0xffffff)
  private readonly key = new DirectionalLight(0xffffff)
  private readonly perspective = new PerspectiveCamera()
  private readonly orthographic = new OrthographicCamera()
  private readonly poses = new Map<string, { source: ModelPreparedSource; pose: ModelPose; rigGuides?: ModelRigGuidePoints }>()
  private readonly selection = new Box3Helper(new Box3(), 0xfb923c)
  private readonly extraSelections: Box3Helper[] = []
  private readonly selectionOutline = new ModelSelectionOutline()
  private readonly viewportStyle = new ModelViewportStyle()
  private readonly inspectionGrid = new ModelInspectionGrid(this.scene)
  private readonly primitives = new PrimitiveScene()
  private readonly particles = new ModelParticleView()
  private readonly shapes = new NativeShapeScene()
  private readonly sceneObjects = new ModelSceneObjectView()
  private camera: PerspectiveCamera | OrthographicCamera = this.perspective
  private shadowStorage?: ResourceReservation
  private currentInspection?: ModelInspection
  private linePickThreshold = .01
  private nativeRig?: { objectId: string; source: NativeSkinSource }
  private rigGuides?: ModelRigGuidePoints
  constructor(private readonly primary: ModelPreparedSource, private readonly sourceFor: (r: Model3DResource) => ModelPreparedSource | undefined) {
    this.scene.add(this.placement, this.ambient, this.key, this.sceneObjects.lights, this.sceneObjects.guide.root, this.selection, this.selectionOutline.root)
    this.placement.add(this.primitives.root, this.shapes.root, this.particles.root)
    this.selection.visible = false
  }
  /** Detach the owned mesh/shape pose for a host scene. Cameras, lighting and
   * inspection guides stay private to Modeling. Dispose still owns the pose. */
  detachPlacement(): Group { return this.placement.removeFromParent() }
  /** Prepare CPU state only, with no native render allocation or clock. Missing
   * resources/revisions fail explicitly rather than silently omitting a model. */
  configure(data: Model3DData, width: number, height: number, lookup?: ModelResourceLookup, inspection?: ModelInspection, requireTextureImages = lookup?.requireTextureImages, sampling: ModelTextureSampling = 'atlas', bakedFrame?: BakedCharacterFrame,
    capture?: import('../links/applyModelLookAt').LookAtCapture): void {
    requireModelCapacity(data.content ? Object.keys(data.content.instances).length : 1)
    this.particles.configure(lookup?.simulationFrames)
    const editView = inspection?.display === 'realtime' ? undefined : inspection
    const isolation = inspection?.isolated
    this.particles.root.visible = !isolation
    const shadows = sceneShadowsEnabled(data, !!editView)
    const stacks = modelTextureStackContext(data.textureSets?.sets, lookup?.imageForAsset, requireTextureImages, sampling)
    const entries = data.content ? Object.entries(data.content.instances) : [['primary', undefined] as const]
    if (bakedFrame && (entries.length !== 1 || !data.content?.instances.primary || inspection))
      throw new Error('A baked frame requires one isolated character without editor inspection overrides.')
    const keep = new Set(entries.map(([id]) => id))
    for (const [id, old] of Array.from(this.poses)) if (!keep.has(id)) { old.pose.dispose(); this.poses.delete(id) }
    this.applyPlacement(data)
    for (const [id, instance] of entries) {
      const working = this.poseEntry(id, instance, lookup)
      if (bakedFrame && instance) {
        working.pose.sampleBaked(instance, bakedFrame, stacks)
        working.rigGuides = undefined
      } else working.rigGuides = working.pose.sample(instance, data.content?.explode ?? 0, !!editView, id, stacks, editView?.rigPreview,
        editView?.importedRig?.rest && editView.importedRig.target.instanceId === id ? editView.importedRig.target : undefined,
        editView?.uvTexturePreview,data)
      const isolatedNodes = isolation && new Set(isolation.filter(s => s.instanceId === id).map(s => s.nodeId))
      working.pose.setInspectionIsolation(isolatedNodes?.has(MODEL_INSTANCE_NODE_ID) ? undefined : isolatedNodes)
      working.pose.setShadows(shadows)
    }
    const nativeObject = data.modeling?.objects.find(object => object.id === editView?.nativeRigObjectId)
    const nativeSource = nativeSkinRecord(nativeObject)?.settings.source
    this.nativeRig = nativeSource && nativeObject ? { objectId: nativeObject.id, source: nativeSource } : undefined
    this.shapes.configure(data.shapes, !!editView, isolation && new Set(isolation.filter(s => s.instanceId === SHAPE_SELECTION_INSTANCE).map(s => s.nodeId)))
    this.primitives.configure(data.modeling, shadows, !!editView, stacks, editView?.uvTexturePreview)
    this.primitives.setInspectionIsolation(isolation && new Set(isolation.filter(s => s.instanceId === PRIMITIVE_SELECTION_INSTANCE).map(s => s.nodeId)))
    const guides = applyModelLookAt(data, ref => this.nodeFor(ref), capture)
    const selected = editView?.selections ?? (editView?.selection ? [editView.selection] : [])
    this.sceneObjects.configure(guides, editView && {
      outputAspect: editView.outputAspect ?? width / height, viewedId: editView.viewedSceneObjectId,
      selected: new Set(selected.filter(s => s.instanceId === SCENE_OBJECT_SELECTION_INSTANCE).map(s => s.nodeId)),
      isolated: isolation && new Set(isolation.filter(s => s.instanceId === SCENE_OBJECT_SELECTION_INSTANCE).map(s => s.nodeId)),
    })
    const c = inspection?.camera ?? modelBoxCamera(data)
    this.camera = c.projection === 'orthographic' ? this.orthographic : this.perspective
    const yaw = MathUtils.degToRad(c.yaw), pitch = MathUtils.degToRad(c.pitch), target = new Vector3(c.targetX, c.targetY, c.targetZ)
    this.camera.position.set(c.distance * Math.sin(yaw) * Math.cos(pitch), c.distance * Math.sin(pitch), c.distance * Math.cos(yaw) * Math.cos(pitch)).add(target)
    if (this.camera instanceof PerspectiveCamera) { this.camera.fov = c.fov; this.camera.aspect = width / height }
    else { const half = c.orthoHeight / 2; this.camera.left = -half * width / height; this.camera.right = half * width / height; this.camera.top = half; this.camera.bottom = -half }
    // At exactly ±90° the usual Y-up vector is parallel to the viewing ray.
    // A yaw-relative horizontal up vector keeps the top/bottom views stable.
    this.camera.up.set(0, 1, 0)
    if (Math.abs(c.pitch) === 90) this.camera.up.set(-Math.sin(yaw) * Math.sign(c.pitch), 0, -Math.cos(yaw) * Math.sign(c.pitch))
    // Editor overrides never enter output. An authored camera supplies its
    // own clip planes to preview, raster output and GLB, with legacy defaults.
    this.camera.near = inspection?.clipNear ?? c.clipping?.near ?? MODEL_CAMERA_CLIPPING_DEFAULTS.near
    this.camera.far = inspection?.clipFar ?? c.clipping?.far ?? MODEL_CAMERA_CLIPPING_DEFAULTS.far
    this.camera.lookAt(target)
    this.camera.rotateZ(MathUtils.degToRad(c.roll ?? 0))
    this.camera.updateProjectionMatrix(); this.camera.updateMatrixWorld(true)
    this.linePickThreshold = (c.projection === 'orthographic' ? c.orthoHeight : 2 * c.distance * Math.tan(MathUtils.degToRad(c.fov / 2))) / height * 6
    this.ambient.intensity = data.lighting.ambient * (data.content?.environment.intensity ?? 1); this.ambient.color.set(data.content?.environment.color ?? '#ffffff')
    this.key.intensity = data.sceneObjects?.objects.some(object => isPunctualSceneLight(object) && object.renderable !== false) ? 0 : data.lighting.key
    this.key.color.set(data.content?.light.color ?? '#ffffff')
    const light = data.content?.light.position ?? { x: 3, y: 5, z: 4 }; this.key.position.set(light.x, light.y, light.z)
    this.key.castShadow = this.key.intensity > 0 && !!data.content?.light.shadows; this.key.shadow.mapSize.set(512, 512)
    if (this.key.castShadow && !this.shadowStorage) {
      this.shadowStorage = editorResourceBudget.reserve('gpu', 512 * 512 * 8) ?? undefined
      if (!this.shadowStorage) throw new Error('3D shadow map exceeds the managed resource budget.')
      this.shadowStorage.commit()
    } else if (!this.key.castShadow && this.shadowStorage) this.releaseShadow()
    // Inspection helpers are independent of imported content. Raster/output
    // callers omit inspection and cannot accidentally render the grid.
    this.inspectionGrid.configure(c, width, height, editView?.gridMode ?? (editView?.showGrid === true ? 'infinite' : 'hidden'), editView?.grid)
    this.currentInspection = inspection; this.scene.updateMatrixWorld(true)
    const meshSelection = selected.filter(value => value.instanceId !== SCENE_OBJECT_SELECTION_INSTANCE)
    const helpers = [this.selection, ...this.extraSelections]
    helpers.forEach(helper => { helper.visible = false })
    const nodes = meshSelection.map(value => this.nodeFor(value)).filter((node): node is Object3D => !!node && visibleInHierarchy(node) && !frozenInHierarchy(node))
    const outlined = this.selectionOutline.configure(inspection?.display === 'wireframe' ? [] : nodes)
    meshSelection.forEach((value, index) => {
      if (index > 255) return
      const node = this.nodeFor(value)
      if (!node || !visibleInHierarchy(node) || frozenInHierarchy(node)) return
      let helper = helpers[index]
      if (!helper) { helper = new Box3Helper(new Box3(), 0xfb923c); this.extraSelections.push(helper); this.scene.add(helper) }
      if (outlined.has(node)) return
      refreshSkinBounds(node); helper.box.setFromObject(node); helper.visible = !helper.box.isEmpty()
    })
  }
  /** Reuse the sampled actor pose and scene roots for an imported-node guide.
   * This synchronous CPU query only prepares that occurrence. No camera,
   * unrelated objects or GPU storage are configured and no handle is returned. */
  importedPositionFrame(data: Model3DData, selection: ModelSelection, lookup?: ModelResourceLookup): ModelImportedPositionFrame | undefined {
    const { instanceId, nodeId } = selection
    const instance = data.content?.instances[instanceId]
    if (!instance?.nodes[nodeId]) return
    this.applyPlacement(data)
    const { pose } = this.poseEntry(instanceId, instance, lookup)
    pose.sample(instance, data.content?.explode ?? 0, true, instanceId, undefined, undefined, undefined, undefined, data)
    const node = pose.getNode(nodeId)
    if (!node?.parent || !visibleInHierarchy(node)) return
    const { x, y, z } = node.getWorldPosition(new Vector3())
    const parent = node.parent.matrixWorld, determinant = parent.determinant()
    return { world: { x, y, z }, parentToWorld: parent.toArray(),
      editable: Number.isFinite(determinant) && determinant !== 0 && !frozenInHierarchy(node) }
  }
  /** Map authored scene TRS and turntable time through the shared scene root. */
  private applyPlacement(data: Model3DData): void {
    this.placement.position.set(data.position.x, data.position.y, data.position.z)
    this.placement.rotation.set(...(['x', 'y', 'z'] as const).map(k => MathUtils.degToRad(data.rotation[k])) as [number, number, number])
    if (data.content?.turntable.enabled) this.placement.rotation.y += MathUtils.degToRad(data.content.turntable.speed * (data.content.timeMs ?? 0) / 1000)
    this.placement.scale.setScalar(data.scale)
  }
  /** Place an initial world-metre target along the mean sampled forward ray.
   * For paired sources allow at least six pivot separations for convergence.
   * Opposing directions use the first ray. No pose or selection is changed. */
  lookAtPoint(sources: readonly ModelSelection[], axis: import('../links/modelLookAt').LookAtAxis) {
    const forward = new Vector3(), center = new Vector3(), first = new Vector3()
    const pivots = sources.map((source, index) => {
      const node = this.nodeFor(source)
      if (!node) throw Error('Load the Look At source before adding a Point.')
      const pivot = node.getWorldPosition(new Vector3())
      const direction = new Vector3()
      direction[axis[1].toLowerCase() as 'x' | 'y' | 'z'] = axis[0] === '+' ? 1 : -1
      direction.transformDirection(node.matrixWorld)
      if (!index) first.copy(direction)
      forward.add(direction)
      center.add(pivot)
      return pivot
    })
    if (!pivots.length) throw Error('Choose a Look At source first.')
    center.divideScalar(pivots.length)
    if (forward.lengthSq() < 1e-20) forward.copy(first)
    const distance = Math.max(1, ...pivots.map(p => p.distanceTo(center) * 12))
    const { x, y, z } = center.addScaledVector(forward.normalize(), distance)
    return { x, y, z }
  }
  /** Resolve a socket in the configured pose, before camera projection. The
   * detached world position includes scene placement, instance and bone scale.
   * Stale bindings fail even if a replacement happens to reuse the node ID. */
  jointWorld(link:import('../animation/jointLink').JointLink,timeMs=0){
    return sampleJointFlight(link,timeMs,target=>this.readSocket(target))
  }
  /** Resolve one already posed endpoint without retaining any Three objects. */
  private readSocket(link:import('../animation/jointLink').JointLink){
    const entry=this.poses.get(link.instanceId)
    const node=entry?.pose.getNode(link.jointId)
    if(!entry||entry.source.inventory.revision!==link.assetRevision||node?.type!=='Bone')
      throw Error('Rebind the missing or changed 3D joint.')
    const {x,y,z}=link.socket
    const point=node.localToWorld(new Vector3(x,y,z))
    return { position: { x:point.x, y:point.y, z:point.z }, visible:visibleInHierarchy(node) }
  }
  /** Project the same socket as a 3D attachment into y-down box pixels.
   * Camera clipping affects the projected artwork only. */
  projectJoint(link:import('../animation/jointLink').JointLink,width:number,height:number,timeMs=0){
    const socket=this.jointWorld(link,timeMs)
    const point=new Vector3().copy(socket.position).project(this.camera)
    const visible=socket.visible&&Math.abs(point.x)<=1&&Math.abs(point.y)<=1&&Math.abs(point.z)<=1
    return {x:(point.x+1)*width/2,y:(1-point.y)*height/2,visible}
  }

  /** Acquire a prepared occurrence pose from the existing composition cache. */
  private poseEntry(id: string, instance?: ModelContentInstance, lookup?: ModelResourceLookup) {
    const resource = instance && id !== 'primary' ? lookup?.(instance.assetId) : undefined
    const source = id === 'primary' ? this.primary : resource && this.sourceFor(resource)
    if (!source) throw new Error(`3D assembly asset '${instance?.assetId}' is not prepared.`)
    const previous = this.poses.get(id)
    if (previous?.source === source) return previous
    if (previous) { previous.pose.dispose(); this.poses.delete(id) }
    const entry = { source, pose: new ModelPose(source), rigGuides: undefined as ModelRigGuidePoints | undefined }
    this.poses.set(id, entry)
    entry.pose.attachTo(this.placement)
    return entry
  }
  /** Resolve the native checker shader capability before renderer selection. */
  requiresRestUvwSampling(): boolean {
    return this.primitives.requiresRestUvwSampling()
  }

  /** Borrow studio lighting for one synchronous draw. Scale directional lights
   * as a group and restore their authored intensities before inspection/export. */
  draw(renderer: WebGLRenderer, studio?: Texture, intensity = 0,
    lighting: Pick<LiveGpuPbrSettings, 'pbrAmbient' | 'pbrDirectional'> = balancedPbrLighting): void {
    const display = this.currentInspection?.display
    this.withRenderView((scene, camera, rest) => {
      const paint = () => renderer.render(scene, camera)
      if (!utilityViewportDisplay(display)) { paint(); return }
      const roots = this.placement.children.filter(child => child !== this.particles.root)
      if (rest) roots.push(rest)
      this.viewportStyle.draw(scene, camera, roots, display, mesh => {
        const id = mesh.userData.choronoPrimitiveId
        return typeof id === 'string' ? this.primitives.getTopology(id) : undefined
      }, paint)
    }, lighting, studio, intensity)
  }
  /** Borrow the configured Three scene/camera and lighting for one synchronous submission.
   * The callback may start preparing native GPU resources for that scene. The
   * authored light intensities are restored before this method returns. */
  withRenderView<T>(paint: (scene: Scene, camera: Camera, restMesh?: Mesh) => T,
    lighting: Pick<LiveGpuPbrSettings, 'pbrAmbient' | 'pbrDirectional'>, studio?: Texture, intensity = 0): T {
    const ambient = this.ambient.intensity, key = this.key.intensity
    const directional = this.sceneObjects.lights.children.filter((object): object is DirectionalLight => object instanceof DirectionalLight)
    this.ambient.intensity = ambient * lighting.pbrAmbient
    this.key.intensity = key * lighting.pbrDirectional
    const intensities = directional.map(light => {
      const original = light.intensity
      light.intensity = original * lighting.pbrDirectional
      return original
    })
    this.scene.environment = studio ?? null
    this.scene.environmentIntensity = intensity
    const rest = this.currentInspection?.display === 'realtime' ? undefined : this.currentInspection?.importedRig
    const original = rest?.rest ? this.uvMesh(rest.target) : undefined
    // Borrow material/UV buffers for one draw. A plain Mesh shows decode-time
    // positions, ahead of imported skeletal deformation and morphs.
    const proxy = original && visibleInHierarchy(original) ? new Mesh(original.geometry, original.material) : undefined
    if (proxy && original) {
      proxy.matrixAutoUpdate = false
      proxy.matrix.copy(original.matrixWorld)
      this.scene.add(proxy)
      proxy.updateMatrixWorld(true)
      original.visible = false
    }
    try { return paint(this.scene, this.camera, proxy) }
    finally {
      if (proxy && original) { proxy.removeFromParent(); original.visible = true }
      this.ambient.intensity = ambient
      this.key.intensity = key
      directional.forEach((light, index) => { light.intensity = intensities[index] })
      this.scene.environment = null
    }
  }
  /** Report the configured output pose and source revisions without starting
   * a download. The caller supplies the data used by the latest configure. */
  inspectGlb(data: Model3DData): ModelGlbReport {
    const sources = Array.from(this.poses, ([instance, { source }]) => {
      const clip = data.content?.instances[instance]?.native
      return { instance, revision: source.inventory.revision, ...(clip && {
        clipId: clip.clipId, clipTimeMs: Math.min(clip.outMs, Math.max(clip.inMs, clip.timeMs)),
      }) }
    })
    const uvLayouts = inspectGlbUvLayouts(data)
    const geometryNotes = nativeGlbGeometryNotes(data)
    const textureNotices = this.inspectTextureOutput(data)
    const materials = inspectGlbMaterials(this.placement)
    return { profile: 'glb-current-pose', timeMs: data.content?.timeMs ?? 0, sources, ...materials,
      blockers: [...materials.blockers, ...nativeShapeGlbBlockers(data)],
      ...(uvLayouts.length ? { uvLayouts } : {}), ...(geometryNotes.length ? { geometryNotes } : {}),
      ...(textureNotices.length ? { textureNotices } : {}) }
  }

  /** Collect notices for visible assignments from the current evaluated
   * meshes, using the same UV channel definitions as material sampling. */
  private inspectTextureOutput(data: Model3DData): GlbTextureNotice[] {
    const notices: GlbTextureNotice[] = []
    for (const set of data.textureSets?.sets ?? []) {
      if (!set.normalBakes?.length && !set.aoBakes?.length && !set.reprojections?.length) continue
      const { assignment } = set
      if (assignment.kind === 'primitive') {
        const mesh = this.primitives.getNode(assignment.objectId)
        const object = data.modeling?.objects.find(item => item.id === assignment.objectId)
        if (!object || !(mesh instanceof Mesh) || !visibleInHierarchy(mesh)) continue
        const channels = object.uv?.channels ?? [{ id: DEFAULT_PRIMITIVE_UV_ID, name: 'UV0', set: 0, points: {} }]
        notices.push(...inspectModelTextureOutput(object.name, mesh.geometry, channels, set))
      } else {
        const inventory = this.poses.get(assignment.instanceId)?.source.inventory
        const part = data.content?.instances[assignment.instanceId]
        const descriptor = inventory?.uvMeshes?.[assignment.nodeId]?.find(item => item.id === assignment.meshId)
        const slot = this.textureSlot(data, { ...assignment, uvSet: 0 })
        if (!descriptor || !part || !slot || !visibleInHierarchy(slot.mesh)) continue
        const channels = importedUvChannels(descriptor, part.meshUvs?.[assignment.nodeId]?.[assignment.meshId])
        notices.push(...inspectModelTextureOutput(part.nodes[assignment.nodeId]?.name ?? part.name, slot.mesh.geometry, channels, set))
      }
    }
    return notices
  }

  /** Export authored output meshes, lights and the configured active camera.
   * When supplied, baked particle frames replace all transient particle geometry
   * and the render camera is serialized before any imported cameras.
   * Editor grid, selection and gizmos are excluded. Deep geometry
   * and material copies freeze the asynchronous exporter against later edits;
   * shared texture image bytes remain borrowed until the operation resolves. */
  async exportGlb(renderParticleFrames?: readonly ParticleMeasurementFrame[]): Promise<Uint8Array> {
    if (this.shapes.root.children.some(node => node.visible)) throw new Error('Native Shape curves require a surface snapshot before GLB export.')
    const uvwBakePlans = new Map<Mesh['geometry'], NativeRestUvwBakePlan>()
    const { blockers } = inspectGlbMaterials(this.placement, uvwBakePlans)
    if (blockers.length) throw new Error(blockers[0])
    const exportScene = new Scene(), placement = cloneSkeleton(this.placement), light = this.key.clone(), camera = this.camera.clone()
    const geometries = new Set<Mesh['geometry']>(), materials = new Set<Material>(), textures = new Set<Texture>()
    let particleGeometry: ReturnType<typeof createModelParticleRenderGeometry> | undefined
    try {
      // Tag the cloned instance boundary, never the live pose or user GLB.
      // A source node ID can recur in multiple instances of the same asset.
      if (renderParticleFrames) for (const [id, { pose }] of Array.from(this.poses)) {
        const copy = placement.children[this.placement.children.indexOf(pose.getMeasureRoot())]
        if (copy) copy.userData.choronoRenderInstance = id
      }
      if (renderParticleFrames) placement.remove(placement.children[this.placement.children.indexOf(this.particles.root)])
      placement.traverse(node => {
        if (!(node instanceof Mesh) && !(node instanceof Line)) return
        // GLTFExporter emits one primitive per draw group, which can reuse
        // the same material index. Persist slot order on this capture only.
        if (renderParticleFrames) node.userData.choronoRenderSlots = Array.isArray(node.material)
          ? node.geometry.groups.map((group: Mesh['geometry']['groups'][number]) => group.materialIndex ?? 0) : [0]
        const uvw = uvwBakePlans.get(node.geometry)
        node.geometry = node.geometry.clone(); geometries.add(node.geometry)
        const cloned = Array.isArray(node.material) ? node.material.map(material => material.clone()) : node.material.clone()
        node.material = cloned
        for (const material of Array.isArray(cloned) ? cloned : [cloned]) materials.add(material)
        if (uvw && cloned instanceof MeshStandardMaterial) {
          const texture = bakeNativeRestUvwTexture(uvw)
          textures.add(texture)
          cloned.map = texture
          cloned.color.setRGB(1, 1, 1)
          delete cloned.userData.choronoRestUvw
          node.geometry.deleteAttribute(NATIVE_REST_UVW_ATTRIBUTE)
          // Three's BufferGeometry clone borrows userData by reference.
          node.geometry.userData = { ...node.geometry.userData }
          delete node.geometry.userData.choronoRestUvwBakeSet
        }
      })
      if (renderParticleFrames) {
        particleGeometry = createModelParticleRenderGeometry(renderParticleFrames)
        if (particleGeometry.root.children.length) placement.add(particleGeometry.root)
      }
      light.lookAt(this.key.target.position)
      light.target.position.set(0, 0, -1); light.add(light.target)
      camera.name = 'Chorono Output'
      // Both desktop render backends use the first camera in a captured GLB.
      if (renderParticleFrames) exportScene.add(camera, placement)
      else exportScene.add(placement, camera)
      if (this.key.intensity > 0) {
        if (renderParticleFrames) light.userData.choronoLight = { version: 1, castShadow: light.castShadow }
        exportScene.add(light)
      }
      const authored = this.sceneObjects.exportLights(!!renderParticleFrames)
      exportScene.add(authored)
      const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js')
      const result = await new GLTFExporter().parseAsync(exportScene, { binary: true, onlyVisible: true, animations: [], includeCustomExtensions: false })
      if (!(result instanceof ArrayBuffer)) throw new Error('3D output exporter did not return a binary GLB.')
      return new Uint8Array(result)
    } finally {
      particleGeometry?.release()
      geometries.forEach(value => value.dispose())
      materials.forEach(value => value.dispose())
      textures.forEach(value => value.dispose())
      exportScene.clear()
    }
  }
  /** Borrow the selected authored mesh for a single editor-only query. */
  private polyView(id: string, width: number, height: number): PrimitivePolyView | null {
    const node = this.primitives.getNode(id), topology = this.primitives.getTopology(id)
    return node && topology && visibleInHierarchy(node) && !frozenInHierarchy(node)
      ? new PrimitivePolyView(node, this.camera, topology, width, height,
        this.currentInspection?.polyXray, this.currentInspection?.polyIgnoreBackfacing) : null
  }
  /** Detach visible posed vertices from the selected native Skin mesh. */
  captureSkinWeights(id: string, width: number, height: number) {
    const mesh = this.primitives.getNode(id), topology = this.primitives.getTopology(id)
    return mesh && topology && visibleInHierarchy(mesh) && !frozenInHierarchy(mesh)
      ? captureSkinWeightVertices(this.placement, mesh, topology, this.camera, width, height) : []
  }
  /** Borrow bind topology and reuse the viewport picker for a selected GLB primitive. */
  private importedPolyView(width: number, height: number) {
    const target = this.currentInspection?.importedRig?.target
    if (!target?.meshId || !this.currentInspection?.importedRig?.rest) return undefined
    const mesh = this.uvMesh(target)
    const original = importedMeshIn(this.poses.get(target.instanceId)?.source.root, target.nodeId, target.meshId)
    const topology = original && importedRigTopology(original.geometry, true)
    if (!mesh || !topology || !visibleInHierarchy(mesh) || frozenInHierarchy(mesh)) return undefined
    return { view: new PrimitivePolyView(mesh, this.camera, topology.mesh, width, height), topology: topology.mesh }
  }

  /** Project plain-data logical components to CSS pixels. */
  projectPoly(id: string, width: number, height: number): PolyProjection | null { return (this.importedPolyView(width, height)?.view ?? this.polyView(id, width, height))?.project(this.currentInspection?.polySnapMidpoints) ?? null }
  /** Pick one logical component; view-only and never enters render output. */
  pickPoly(id: string, mode: PolySelectionMode, x: number, y: number, width: number, height: number): string | null {
    const imported = this.importedPolyView(width, height)
    return imported ? imported.view.pick('edge', x, y, new Set(closedEdgeLoops(imported.topology, IMPORTED_LOOP_PLANAR_DEVIATION).keys()))
      : this.polyView(id, width, height)?.pick(mode, x, y) ?? null
  }
  /** Query projected components of one visible editable mesh without writing source. */
  selectPolyRegion(id: string, mode: PolySelectionMode, region: SelectionRegion, containment: SelectionContainMode, width: number, height: number): string[] {
    return this.polyView(id, width, height)?.selectRegion(mode, region, containment) ?? []
  }
  /** Resolve a selection to its own transform pivot, including the assembly's
   * placement group above the normalized glTF hierarchy. */
  /** Detach a sampled world frame. Use after configure, including Look At
   * and skeletal sampling. Never expose a live object or matrix to the UI. */
  pointParentMatrix(ref: ModelSelection) {
    const node = this.nodeFor(ref)
    if (!node) throw Error('Point parent unavailable.')
    node.updateWorldMatrix(true, false)
    return node.matrixWorld.toArray()
  }
  private nodeFor(s: ModelSelection) {
    if (s.instanceId === SCENE_OBJECT_SELECTION_INSTANCE) return this.sceneObjects.marker(s.nodeId)
    if (s.instanceId === SHAPE_SELECTION_INSTANCE) return this.shapes.getNode(s.nodeId)
    if (s.instanceId === PRIMITIVE_SELECTION_INSTANCE) return this.primitives.getNode(s.nodeId)
    const pose = this.poses.get(s.instanceId)?.pose
    return s.nodeId === MODEL_INSTANCE_NODE_ID ? pose?.getMeasureRoot() : pose?.getNode(s.nodeId)
  }
  private selected() { const s = this.currentInspection?.selection; return s ? this.nodeFor(s) : undefined }
  /** Project the prepared pose's visible imported bones. The 2D guide stays out of rendered/exported geometry. */
  projectSkeleton(instanceId: string, width: number, height: number): ModelRigProjection {
    if (instanceId === PRIMITIVE_SELECTION_INSTANCE && this.nativeRig) {
      const node = this.primitives.getNode(this.nativeRig.objectId)
      return node && visibleInHierarchy(node) ? projectNativeSkeleton(this.nativeRig.source, node.matrixWorld, this.camera, width, height) : { joints: [] }
    }
    const instance = this.poses.get(instanceId)
    if (!instance) return { joints: [] }
    const native = this.currentInspection?.importedRig
    const mesh = native?.target.instanceId === instanceId && native.source ? this.uvMesh(native.target) : undefined
    const local = mesh && native?.source && visibleInHierarchy(mesh)
      ? projectNativeSkeleton(native.source, mesh.matrixWorld, this.camera, width, height) : undefined
    // The loop picker shows the bind mesh, so omit the original posed guides
    // until capture ends. This also keeps dense face and finger rigs off the loop overlay.
    if (native?.rest && native.target.instanceId === instanceId) return local ?? { joints: [] }
    const points: ModelJointPoint[] = [], position = new Vector3()
    for (const { id, kind } of instance.source.inventory.nodes) {
      if (kind !== 'Bone') continue
      const node = instance.pose.getNode(id)
      if (!node || !visibleInHierarchy(node)) continue
      node.getWorldPosition(position).project(this.camera)
      if (!Number.isFinite(position.z) || position.z < -1 || position.z > 1) continue
      let parent = node.parent
      while (parent && parent.type !== 'Bone') parent = parent.parent
      points.push({ id, parentId: parent?.userData.choronoNode, x: (position.x + 1) * width / 2, y: (1 - position.y) * height / 2 })
    }
    /** Project one optional world-space IK marker without exposing the pose's native vectors. */
    const guide = (value?: Vector3) => {
      if (!value) return undefined
      position.copy(value).project(this.camera)
      if (!Number.isFinite(position.z) || position.z < -1 || position.z > 1) return undefined
      return { x: (position.x + 1) * width / 2, y: (1 - position.y) * height / 2 }
    }
    const guides = instance.rigGuides
    return { joints: local ? [...points, ...local.joints] : points, fkHelpers: local?.fkHelpers, target: guide(guides?.target), pole: guide(guides?.pole), ikStatus: guides?.status,
      limitedEyes: instance.pose.getLimitedEyes(),
      poseDriverMeasurement: instance.pose.getPoseDriverMeasurement() }
  }
  /** Ray hit returns the closest imported ancestor, including meshes nested in
   * a multi-primitive node. Helpers and invisible branches are excluded. */
  pick(x: number, y: number, width: number, height: number): ModelSelection | null {
    this.selection.visible = false
    refreshSkinBounds(this.placement)
    const ray = new Raycaster(); ray.setFromCamera(new Vector2(x / width * 2 - 1, 1 - y / height * 2), this.camera)
    for (const hit of ray.intersectObject(this.sceneObjects.markers, true)) {
      const id = hit.object.userData.choronoSceneObjectId
      if (typeof id === 'string' && !frozenInHierarchy(hit.object)) return { instanceId: SCENE_OBJECT_SELECTION_INSTANCE, nodeId: id }
    }
    ray.params.Line.threshold = this.linePickThreshold
    for (const hit of ray.intersectObject(this.placement, true)) {
      let n = hit.object, visible = true
      for (let p: typeof n | null = n; p; p = p.parent) if (!p.visible) visible = false
      if (!visible || frozenInHierarchy(hit.object)) continue
      if (typeof hit.object.userData.choronoShapeId === 'string') return { instanceId: SHAPE_SELECTION_INSTANCE, nodeId: hit.object.userData.choronoShapeId }
      if (typeof hit.object.userData.choronoPrimitiveId === 'string') return { instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: hit.object.userData.choronoPrimitiveId }
      while (!n.userData.choronoNode && n.parent) n = n.parent
      for (const [id, { pose }] of Array.from(this.poses)) if (pose.getNode(n.userData.choronoNode) === n) return { instanceId: id, nodeId: n.userData.choronoNode }
    }
    return null
  }
  /** Pick the first visible surface. Imported face ordinals survive UV
   * expansion; native render triangles resolve to their logical polygon IDs. */
  pickUvFace(target: ModelUvFaceTarget, x: number, y: number, width: number, height: number): string | null {
    const node = this.nodeFor(target)
    if (!node || frozenInHierarchy(node)) return null
    const hit = this.frontUvHit(x, y, width, height)
    if (!(hit?.object instanceof Mesh) || hit.faceIndex == null) return null
    if (target.instanceId === PRIMITIVE_SELECTION_INSTANCE)
      return hit.object === node ? hit.object.geometry.userData.choronoFaceIds?.[hit.faceIndex] ?? null : null
    const binding = hit.object.userData.choronoMaterialSlots
    if (binding?.ownerId !== target.nodeId || binding.meshId !== target.meshId) return null
    for (let ancestor: Object3D | null = hit.object; ancestor; ancestor = ancestor.parent)
      if (ancestor === node) return `f${hit.faceIndex}`
    return null
  }
  /** Resolve the exact source primitive in its configured instance hierarchy. */
  private uvMesh(target: ModelUvFaceTarget): Mesh | undefined {
    const node = this.nodeFor(target)
    if (target.instanceId === PRIMITIVE_SELECTION_INSTANCE) return node instanceof Mesh ? node : undefined
    let mesh: Mesh | undefined
    node?.traverse(child => {
      if (!(child instanceof Mesh)) return
      const binding = child.userData.choronoMaterialSlots
      if (binding?.ownerId === target.nodeId && binding?.meshId === target.meshId) mesh = child
    })
    return mesh
  }
  /** Resolve a revision-bound slot without admitting neighboring materials. */
  private textureSlot(data: Model3DData, target: ModelTextureSurfaceTarget) {
    const mesh = this.uvMesh(target)
    if (!mesh) return undefined
    if (target.instanceId === PRIMITIVE_SELECTION_INSTANCE) {
      const topology = this.primitives.getTopology(target.nodeId)
      const object = data.modeling?.objects.find(object => object.id === target.nodeId)
      const faceSlots = object && evaluatePolyObject(resolvePrimitiveReference(object, data.modeling!.objects)).faceSlots
      const names: readonly string[] | undefined = mesh.geometry.userData.choronoFaceIds
      if (!topology || !names) return undefined
      return { mesh, faces: () => modelTextureFaceSource(mesh.geometry, target.uvSet,
        nativeTextureTopology(topology), target.slotId, undefined, { faceSlots, slotId: target.slotId }),
      accepts: (face: number) => (faceSlots?.[names[face]] ?? 'base') === target.slotId,
      id: (face: number) => names[face] }
    }
    if (!target.revision || target.revision !== this.poses.get(target.instanceId)?.source.inventory.revision) return undefined
    const binding = mesh.userData.choronoMaterialSlots as ModelMeshMaterialSlots | undefined
    const slotIndex = binding?.slots.findIndex(slot => slot?.id === target.slotId) ?? -1
    if (slotIndex < 0 || !target.meshId) return undefined
    const revision = target.revision, meshId = target.meshId
    return { mesh, faces: () => modelTextureFaceSource(mesh.geometry, target.uvSet,
      importedTextureTopology(revision, target.nodeId, meshId), target.slotId, Array.isArray(mesh.material) ? slotIndex : undefined),
    accepts: (_face: number, material: number) => material === slotIndex, id: (face: number) => `f${face}` }
  }

  /** Detach face IDs and evaluated UV triangles without changing selection. */
  textureFaceIds(data: Model3DData, target: ModelTextureSurfaceTarget, options?: Parameters<TextureFaceIdSource['read']>[0]) {
    return this.textureSlot(data, target)?.faces().read(options)
  }

  /** Resolve the frontmost visible mesh's assignment without taking a
   * selection dependency. Imported slots retain source revision identity. */
  pickTextureAssignment(data: Model3DData, x: number, y: number, width: number, height: number): ModelTextureAssignment | null {
    const hit = this.frontUvHit(x, y, width, height)
    if (!(hit?.object instanceof Mesh) || hit.faceIndex == null || frozenInHierarchy(hit.object)) return null
    const objectId: string | undefined = hit.object.userData.choronoPrimitiveId
    if (objectId) {
      const object = data.modeling?.objects.find(value => value.id === objectId)
      if (!object || object.referenceOf) return null
      const faceId: string | undefined = hit.object.geometry.userData.choronoFaceIds?.[hit.faceIndex]
      if (!faceId) return null
      const slotId = evaluatePolyObject(object).faceSlots?.[faceId] ?? 'base'
      return { kind: 'primitive', objectId, slotId }
    }
    const binding = hit.object.userData.choronoMaterialSlots as ModelMeshMaterialSlots | undefined
    const slot = binding?.slots[hit.face?.materialIndex ?? 0]
    if (!binding || !slot) return null
    for (let node: Object3D | null = hit.object; node; node = node.parent) {
      if (node.userData.choronoNode !== binding.ownerId) continue
      for (const [instanceId, { pose, source }] of Array.from(this.poses)) {
        if (pose.getNode(binding.ownerId) === node) return {
          kind: 'imported', instanceId, revision: source.inventory.revision,
          nodeId: binding.ownerId, meshId: binding.meshId, slotId: slot.id,
        }
      }
    }
    return null
  }

  /** Pick a visible source face under a client-space point for a categorical mask. */
  pickTextureFace(data: Model3DData, target: ModelTextureSurfaceTarget, x: number, y: number, width: number, height: number): TextureFaceHit | null {
    const slot = this.textureSlot(data, target)
    if (!slot || frozenInHierarchy(slot.mesh)) return null
    const hit = this.frontUvHit(x, y, width, height)
    if (!hit || hit.object !== slot.mesh || hit.faceIndex == null || !slot.accepts(hit.faceIndex, hit.face?.materialIndex ?? 0)) return null
    const id = slot.id(hit.faceIndex)
    return id === undefined ? null : { id, ordinal: hit.faceIndex }
  }

  /** Read a single low assignment and explicitly selected high primitive in
   * scene space. Geometry lifetimes remain internal to this sample. */
  captureTextureBake(data: Model3DData, target: ModelTextureSurfaceTarget, source: ModelUvFaceTarget, mode?: MeshBakeMode) {
    const low = this.textureSlot(data, target), high = this.uvMesh(source)
    if (!low || !high) throw new Error('The source or target bake mesh is unavailable.')
    return captureTextureBake(low.mesh, high, target.uvSet, low.accepts, mode)
  }

  /** Borrow one evaluated slot and emit matching source/target corner arrays.
   * Tangent frames are captured only for normal-map transfer. */
  captureTextureReprojection(data: Model3DData, target: ModelTextureSurfaceTarget, destination: number,
    port: ReprojectPort): TextureReprojectionSurface {
    const sourceSlot = this.textureSlot(data, target)
    const targetSlot = this.textureSlot(data, { ...target, uvSet: destination })
    if (!sourceSlot || !targetSlot || sourceSlot.mesh !== targetSlot.mesh)
      throw new Error('Select two UV channels on the same material assignment.')
    const { geometry } = sourceSlot.mesh
    const frames = port === 'normalMap' ? {
      source: modelBakeFrames(geometry, target.uvSet), target: modelBakeFrames(geometry, destination),
    } : undefined
    return {
      source: sourceSlot.faces().read(), target: targetSlot.faces().read(), frames,
      sourceKey: modelReprojectionKey(geometry, target.uvSet), sourceBakeKey: modelBakeTargetKey(geometry, target.uvSet),
      targetKey: modelReprojectionKey(geometry, destination),
    }
  }

  /** Snapshot the exact material assignment for the projected brush.
   * Neighboring slots stay in the visibility scene as occluding geometry. */
  captureTextureSurface(data: Model3DData, target: ModelTextureSurfaceTarget, width: number, height: number, bounds: ScreenBounds) {
    const slot = this.textureSlot(data, target)
    if (!slot || !visibleInHierarchy(slot.mesh) || frozenInHierarchy(slot.mesh)) return undefined
    return captureTextureSurface(this.placement, this.camera, slot.mesh, target.uvSet, width, height, bounds, slot.accepts)
  }

  /** The first visible triangle occludes everything behind it, even when it
   * does not belong to the active UV or mask assignment. */
  private frontUvHit(x: number, y: number, width: number, height: number) {
    refreshSkinBounds(this.placement)
    const ray = new Raycaster()
    ray.setFromCamera(new Vector2(x / width * 2 - 1, 1 - y / height * 2), this.camera)
    return ray.intersectObject(this.placement, true)
      .find(item => item.object instanceof Mesh && visibleInHierarchy(item.object))
  }
  /** Borrow the currently configured mesh for a screen-space UV query. */
  projectUvFaces(target: ModelUvFaceTarget, ids: readonly string[], width: number, height: number): readonly ModelUvScreenFace[] {
    const mesh = this.uvMesh(target)
    if (!mesh || !visibleInHierarchy(mesh)) return []
    const topology = target.instanceId === PRIMITIVE_SELECTION_INSTANCE ? this.primitives.getTopology(target.nodeId) : undefined
    return projectModelUvFaces(mesh, this.camera, ids, width, height, topology)
  }
  /** Snapshot the configured scene matrix without exposing mutable Three state. */
  uvWorldMatrix(target: ModelUvFaceTarget): readonly number[] | undefined {
    return this.uvMesh(target)?.matrixWorld.toArray()
  }
  /** Select visible 3D objects by their projected screen-space bounds. Region
   * geometry reuses 2D selection predicates; bounds are in CSS pixels and the
   * active inspection camera handles perspective/orthographic projection.
   * Non-renderable or fully behind-camera nodes are excluded. */
  selectRegion(region: SelectionRegion, containment: SelectionContainMode, width: number, height: number): ModelSelection[] {
    refreshSkinBounds(this.placement)
    const bounds = collectVisibleBounds(this.placement)
    const matches = (rect: { x: number; y: number; w: number; h: number }) => {
      if (region.kind === 'box') return containment === 'inside' ? rectInsideRect(rect, region) : rectIntersectsRect(rect, region)
      if (region.kind === 'circle') { const circle = { x: region.cx, y: region.cy, r: region.r }; return containment === 'inside' ? rectInsideCircle(rect, circle) : rectIntersectsCircle(rect, circle) }
      if (region.kind === 'lasso') return containment === 'inside' ? rectInsidePolygon(rect, region.points) : rectIntersectsPolygon(rect, region.points)
      return rectIntersectsCircle(rect, { x: region.cx, y: region.cy, r: region.r })
    }
    const found: ModelSelection[] = []
    for (const [instanceId, { source, pose }] of Array.from(this.poses)) for (const info of source.inventory.nodes) {
      const node = pose.getNode(info.id), rect = node && projectedVisibleBounds(bounds.get(node), this.camera, width, height)
      if (rect && node && !frozenInHierarchy(node) && matches(rect)) found.push({ instanceId, nodeId: info.id })
    }
    for (const object of this.primitives.root.children) {
      const rect = projectedVisibleBounds(bounds.get(object), this.camera, width, height)
      if (rect && !frozenInHierarchy(object) && matches(rect)) found.push({ instanceId: PRIMITIVE_SELECTION_INSTANCE, nodeId: object.userData.choronoPrimitiveId })
    }
    for (const object of this.shapes.root.children) {
      const rect = projectedVisibleBounds(bounds.get(object), this.camera, width, height)
      if (rect && !frozenInHierarchy(object) && matches(rect)) found.push({ instanceId: SHAPE_SELECTION_INSTANCE, nodeId: object.userData.choronoShapeId })
    }
    for (const object of this.sceneObjects.markers.children) {
      const rect = projectedVisibleBounds(new Box3().setFromObject(object), this.camera, width, height)
      if (rect && !frozenInHierarchy(object) && matches(rect)) found.push({ instanceId: SCENE_OBJECT_SELECTION_INSTANCE, nodeId: object.userData.choronoSceneObjectId })
    }
    return found
  }
  /** Project selected object or logical mesh-component XYZ axes to CSS pixels.
   * Returned scale converts a handle drag into local source units, including
   * imported ancestor transforms. Primitive local units are metres. */
  gizmo(width: number, height: number): ModelGizmo | null {
    const node = this.selected(), s = this.currentInspection?.selection
    if (!node || !s || !visibleInHierarchy(node) || frozenInHierarchy(node)) return null
    const vertexIds = new Set(this.currentInspection?.vertexGizmoIds)
    const vertices = vertexIds.size && s.instanceId === PRIMITIVE_SELECTION_INSTANCE
      ? this.primitives.getTopology(s.nodeId)?.vertices.filter(vertex => vertexIds.has(vertex.id)) : undefined
    const pivot = vertices?.length ? vertices.reduce((sum, vertex) => sum.add(new Vector3(vertex.position.x, vertex.position.y, vertex.position.z)), new Vector3()).multiplyScalar(1 / vertices.length) : undefined
    if (vertexIds.size && !pivot) return null
    const handles = projectOrientedModelGizmo(node, this.camera, width, height, this.currentInspection?.transformSpace ?? 'scene', pivot)
    refreshSkinBounds(node)
    const box = collectVisibleBounds(this.placement).get(node)
    const rect = projectedVisibleBounds(box, this.camera, width, height)
    const screenRadius = rect ? Math.max(52, Math.min(180, Math.max(rect.w, rect.h) * .62 + 12)) : 65
    return { ...handles, screenRadius,
      localUnitsPerPresentation: s.nodeId === MODEL_INSTANCE_NODE_ID || s.instanceId === PRIMITIVE_SELECTION_INSTANCE
        || s.instanceId === SHAPE_SELECTION_INSTANCE || s.instanceId === SCENE_OBJECT_SELECTION_INSTANCE ? 1 : this.poses.get(s.instanceId)!.pose.radius }
  }
  /** Project 3D Simulation guides without adding scene meshes, changing selection, or joining output. */
  projectEmitters(emitters: readonly ModelEmitterProjectionInput[], width: number, height: number): ModelEmitterProjection[] {
    const project = (p: Vector3) => {
      this.placement.localToWorld(p).project(this.camera)
      return { x: (p.x + 1) * width / 2, y: (1 - p.y) * height / 2, depth: p.z }
    }
    const visibleDepth = (point: ReturnType<typeof project>) => Number.isFinite(point.x + point.y) && point.depth >= -1 && point.depth <= 1
    return emitters.map(({ id, center, outline, showGizmo }) => {
      const p = new Vector3(...center), point = project(p.clone())
      const origin = visibleDepth(point) && point.x >= 0 && point.y >= 0 && point.x <= width && point.y <= height
        ? { x: point.x, y: point.y } : undefined
      const paths = outline.map(line => line.map(vertex => project(new Vector3(...vertex)))).filter(line => line.every(visibleDepth))
      const gizmo = origin && showGizmo ? {
        ...projectModelGizmoAxes(origin, axis => {
          const end = p.clone(); end[axis] += 1
          return project(end)
        }), screenRadius: 65, localUnitsPerPresentation: 1,
      } : undefined
      return { id, origin, outline: paths, gizmo }
    })
  }
  /** Convert a viewport ray hit to model-root metres. Empty space uses local Y=0. */
  pickEmitterPoint(x: number, y: number, width: number, height: number): readonly [number, number, number] | undefined {
    const ray = new Raycaster()
    ray.setFromCamera(new Vector2(x / width * 2 - 1, 1 - y / height * 2), this.camera)
    const hit = ray.intersectObject(this.primitives.root, true).find(item => visibleInHierarchy(item.object))
    const point = hit ? this.placement.worldToLocal(hit.point) :
      ray.ray.applyMatrix4(this.placement.matrixWorld.clone().invert()).intersectPlane(new Plane(new Vector3(0, 1, 0)), new Vector3())
    if (!point || !Number.isFinite(point.x + point.y + point.z)) return undefined
    return [point.x, point.y, point.z]
  }
  /** Read visible Y-up world bounds after current pose, primitive and scene
   * transforms. Imported spans are normalized until their instance is
   * calibrated; no geometry or source value is modified by this query. */
  measure(selection: ModelSelection): ModelWorldMeasurement | null {
    refreshSkinBounds(this.placement)
    const bounds = collectVisibleBounds(this.placement), node = this.nodeFor(selection), box = node && bounds.get(node)
    if (!box || box.isEmpty()) return null
    const result: ModelWorldMeasurement = { selected: dimensionsOf(box) }
    if (selection.instanceId !== PRIMITIVE_SELECTION_INSTANCE) {
      const root = this.poses.get(selection.instanceId)?.pose.getMeasureRoot(), instanceBox = root && bounds.get(root)
      if (instanceBox && !instanceBox.isEmpty()) result.instance = dimensionsOf(instanceBox)
    }
    return result
  }
  /** Frame selected world bounds; no source camera is written. */
  frame() {
    const node = this.selected(); refreshSkinBounds(node ?? this.placement)
    const bounds = new Box3().setFromObject(node ?? this.placement)
    const selected = this.currentInspection?.selection
    const aim = selected?.instanceId === SCENE_OBJECT_SELECTION_INSTANCE ? this.sceneObjects.frameTarget(selected.nodeId) : undefined
    if (aim) bounds.expandByPoint(new Vector3(aim.x, aim.y, aim.z))
    if (bounds.isEmpty()) return this.primary.root.userData.choronoEmptyScene === true
      ? { target: { x: 0, y: 0, z: 0 }, distance: 3.5, orthoHeight: 2.8 } : null
    const target = bounds.getCenter(new Vector3()), radius = Math.max(.01, bounds.getSize(new Vector3()).length() / 2)
    return { target: { x: target.x, y: target.y, z: target.z }, distance: Math.max(.1, radius * 3.5), orthoHeight: radius * 2.8 }
  }
  /** A secondary source may be evicted independently once consumer pins close.
   * Drop its borrowed pose before its shared geometry/textures are destroyed. */
  releaseSource(source: ModelPreparedSource): void {
    for (const [id, value] of Array.from(this.poses)) if (value.source === source) { value.pose.dispose(); this.poses.delete(id) }
  }
  /** Dispose GPU storage before uncharging; clearing the handle permits a later
   * explicit re-enable to allocate a fresh target rather than a disposed one. */
  private releaseShadow(): void { this.key.shadow.dispose(); this.key.shadow.map = null; this.shadowStorage?.release(); this.shadowStorage = undefined }
  /** Dispose mutable poses/helpers/shadow maps before shared sources disappear. */
  dispose(): void {
    this.viewportStyle.dispose()
    this.poses.forEach(v => v.pose.dispose()); this.poses.clear()
    for (const helper of [this.selection, ...this.extraSelections]) { helper.geometry.dispose(); (Array.isArray(helper.material) ? helper.material : [helper.material]).forEach(m => m.dispose()) }
    this.nativeRig = undefined
    this.primitives.dispose()
    this.shapes.dispose()
    this.particles.dispose()
    this.sceneObjects.dispose()
    this.selectionOutline.dispose()
    this.inspectionGrid.dispose()
    this.releaseShadow(); this.scene.clear()
  }
}

/** A selected descendant remains hidden when any imported ancestor is hidden. */
function visibleInHierarchy(node: Object3D): boolean {
  for (let current: Object3D | null = node; current; current = current.parent) if (!current.visible) return false
  return true
}

/** A frozen parent locks its complete imported subtree from editor picking. */
function frozenInHierarchy(node: Object3D): boolean {
  for (let current: Object3D | null = node; current; current = current.parent) if (current.userData.choronoFrozen === true) return true
  return false
}

/** Exact inspected skin bounds use the current pose. Output rendering disables
 * skin frustum culling instead of scanning every vertex on each export frame.
 * Only selection/picking/framing pays this bounded CPU geometry cost. */
function refreshSkinBounds(root: import('three').Object3D): void {
  root.updateWorldMatrix(true, true)
  root.traverse(node => { if (node instanceof SkinnedMesh) { node.skeleton.update(); node.computeBoundingBox(); node.computeBoundingSphere() } })
}

/** Collect visible subtree bounds once, so selecting many imported nodes does
 * not repeatedly traverse shared descendants. Sampled visibility is respected. */
function collectVisibleBounds(root: Object3D): WeakMap<Object3D, Box3> {
  const bounds = new WeakMap<Object3D, Box3>()
  const visit = (node: Object3D, ancestorsVisible: boolean): Box3 => {
    const box = new Box3(), visible = ancestorsVisible && node.visible
    if (visible) {
      if (node instanceof Mesh || node instanceof Line || node instanceof Points) {
        if (!(node instanceof SkinnedMesh) && !node.geometry.boundingBox) node.geometry.computeBoundingBox()
        const local = node instanceof SkinnedMesh ? node.boundingBox : node.geometry.boundingBox
        if (local) box.union(local.clone().applyMatrix4(node.matrixWorld))
      }
      for (const child of node.children) box.union(visit(child, true))
    }
    bounds.set(node, box)
    return box
  }
  visit(root, true)
  return bounds
}

/** Project visible world bounds to CSS pixels. Clipped corners are ignored;
 * this is a bounds selection, not a pixel-perfect silhouette test. */
function projectedVisibleBounds(box: Box3 | undefined, camera: PerspectiveCamera | OrthographicCamera, width: number, height: number) {
  if (!box || box.isEmpty()) return null
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity, visible = false
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
    const point = new Vector3(x, y, z).project(camera)
    if (point.z < -1 || point.z > 1 || !Number.isFinite(point.x) || !Number.isFinite(point.y)) continue
    visible = true
    const px = (point.x + 1) * width / 2, py = (1 - point.y) * height / 2
    left = Math.min(left, px); top = Math.min(top, py); right = Math.max(right, px); bottom = Math.max(bottom, py)
  }
  return visible ? { x: left, y: top, w: right - left, h: bottom - top } : null
}

/** Convert a world AABB to the shared Width X / Length Z / Height Y contract. */
function dimensionsOf(box: Box3): ModelWorldBounds {
  const size = box.getSize(new Vector3()), center = box.getCenter(new Vector3())
  return { width: size.x, length: size.z, height: size.y, center: { x: center.x, y: center.y, z: center.z } }
}
