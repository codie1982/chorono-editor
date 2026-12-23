import { FaceHelperDeformer } from '../face/helpers/FaceHelperDeformer'
import { BAKED_TRANSFORM_STRIDE, bakedCharacterStride, type BakedCharacterFrame } from '../character/bakedCharacter'
import { applyModelFace } from '../face/applyModelFace'
import { assertModelFaceInventory, modelFaceJointIds } from '../face/modelFaceSource'
import { modelFraming } from './modelFraming'
import { AnimationMixer, Box3, Group, LoopOnce, MathUtils, Mesh, Object3D, Quaternion, SkinnedMesh, Vector3 } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { editorResourceBudget, type ResourceReservation } from '../../resources/budget'
import type { ModelContentInstance } from '../content/types'
import type { ModelPreparedSource } from '../resources/modelInventory'
import type { ModelTextureStackContext } from '../texture/modelTextureStackBinding'
import { ModelPoseMaterials } from './ModelPoseMaterials'
import { applyModelRigPreview } from './applyModelRigPreview'
import { applyModelIk, type ModelRigGuidePoints } from './applyModelIk'
import { applyModelPoseDriver, type ModelPoseDriverMeasurement } from './applyModelPoseDriver'
import { assertModelRigInventory } from '../rig/modelRigSource'
import { assertModelPoseDriverInventory } from '../rig/modelPoseDriver'
import type { ModelRigPreview } from '../rig/modelRigPreview'
import type { ModelUvFaceTarget, ModelUvTexturePreview } from '../inspection/types'

/** One bounded mutable pose for a composition slot. Skeletons and materials are
 * cloned; geometry and immutable textures are borrowed from a pinned source.
 * Every sample resets TRS/morph state and the mixer before absolute seeking,
 * making backwards seeks and A→B→A independent. No clock or rAF is owned here.
 */
export class ModelPose {
  private readonly root: Object3D
  private readonly framing = new Group()
  private readonly placement = new Group()
  private readonly nodes = new Map<string, Object3D>()
  private readonly rest: { node: Object3D; position: Vector3; quaternion: Object3D['quaternion']; scale: Vector3; visible: boolean; morph?: number[] }[] = []
  private readonly explodeOffsets = new Map<Object3D, Vector3>()
  private readonly helpers = new FaceHelperDeformer()
  private readonly materials: ModelPoseMaterials
  private readonly mixer: AnimationMixer
  private reservation: ResourceReservation
  private disposed = false
  private limitedEyes: readonly string[] = []
  private poseDriverMeasurement?: ModelPoseDriverMeasurement
  private readonly baselines: Map<string, ModelPreparedSource['inventory']['nodes'][number]>
  readonly radius: number
  constructor(private readonly source: ModelPreparedSource) {
    this.baselines = new Map(source.inventory.nodes.map(n => [n.id, n]))
    const bytes = Math.max(4096, source.inventory.nodes.length * 2048 + source.materials.size * 4096)
    const reservation = editorResourceBudget.reserve('derived', bytes)
    if (!reservation) throw new Error('3D pose exceeds the managed resource budget.')
    this.reservation = reservation
    let ownedMaterials: ModelPoseMaterials | undefined
    try {
      this.root = clone(source.root)
      this.materials = ownedMaterials = new ModelPoseMaterials(source, this.root)
      this.materials.sample()
      this.root.traverse(node => {
        if (node.userData.choronoNode) this.nodes.set(node.userData.choronoNode, node)
        if (node instanceof SkinnedMesh) node.frustumCulled = false
        this.rest.push({ node, position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone(), visible: node.visible,
          morph: node instanceof Mesh ? node.morphTargetInfluences?.slice() : undefined })
      })
      this.root.updateMatrixWorld(true)
      const { center, radius } = modelFraming(this.root)
      this.radius = radius
      // Descend through unary import wrappers, then separate the first real
      // assembly branches. A single mesh never invents fracture/topology.
      const branches = (node: Object3D): Object3D[] => {
        const children = node.children.filter(child => !new Box3().setFromObject(child).isEmpty())
        return children.length > 1 ? children : children.length === 1 ? branches(children[0]) : []
      }
      for (const node of branches(this.root)) {
        const partCenter = new Box3().setFromObject(node).getCenter(new Vector3())
        const localCenter = node.parent ? node.parent.worldToLocal(center.clone()) : center.clone()
        if (node.parent) node.parent.worldToLocal(partCenter)
        this.explodeOffsets.set(node, partCenter.sub(localCenter).normalize().multiplyScalar(this.radius))
      }
      this.framing.scale.setScalar(1 / this.radius); this.framing.position.copy(center).multiplyScalar(-1 / this.radius); this.framing.add(this.root)
      this.placement.add(this.framing); this.mixer = new AnimationMixer(this.root); reservation.commit()
    } catch (error) { ownedMaterials?.dispose(); reservation.release(); throw error }
  }
  /** Borrow a node for the adjacent Three composition's synchronous geometric
   * queries. Never pass this native handle into application/UI/source data. */
  getNode(id: string): Object3D | undefined { return this.nodes.get(id) }
  /** Read only the IDs of eyes unable to reach the last sampled target. */
  getLimitedEyes(): readonly string[] { return this.limitedEyes }
  /** Return the most recent evaluated driver readout without exposing native
   * pose handles. Reset, baked playback and invalid measurements clear it. */
  getPoseDriverMeasurement(): ModelPoseDriverMeasurement | undefined { return this.poseDriverMeasurement }
  /** Borrow only within the owning composition for world-bounds queries. */
  getMeasureRoot(): Object3D { return this.placement }
  /** Apply a temporary view filter after sample. Selected subtrees and their
   * ancestors stay visible; the next sample restores authored visibility. */
  setInspectionIsolation(ids?: ReadonlySet<string>): void {
    if (!ids) return
    const allowed = new Set<Object3D>()
    for (const id of Array.from(ids)) {
      const selected = this.nodes.get(id)
      if (!selected) continue
      selected.traverse(node => allowed.add(node))
      for (let parent: Object3D | null = selected.parent; parent; parent = parent.parent) allowed.add(parent)
    }
    this.root.traverse(node => { node.visible = node.visible && allowed.has(node) })
  }
  /** Connect the owned placement wrapper to the adjacent backend world. */
  attachTo(parent: Object3D): void { parent.add(this.placement) }
  /** Configure native mesh shadow flags without exposing mutable node maps. */
  setShadows(enabled: boolean): void { this.root.traverse(n => { if (n instanceof Mesh) { n.castShadow = enabled; n.receiveShadow = enabled } }) }
  /** Reset native state and sample one instance. Changed node channels override
   * rest values only; native clip channels are protected by source validation.
   * Freeze markers affect editor picking; render-disabled nodes stay visible
   * only when an inspection view is supplied. Material copies are private to
   * this pose; texture images remain borrowed. A matching test IK replaces
   * saved IK for this frame. Local quaternion offsets compound legacy TRS
   * without changing its Euler values. Test and saved face use one adapter.
   * The driver samples the solved segment, then applies local offsets. A
   * failed saved solve blocks output and returns a diagnostic in inspection. */
  sample(instance?: ModelContentInstance, explode = 0, inspection = false, instanceId = 'primary', stacks?: ModelTextureStackContext,
    preview?: ModelRigPreview, rest?: ModelUvFaceTarget, uvTexturePreview?: ModelUvTexturePreview, frameModel?:import('../types').Model3DData): ModelRigGuidePoints | undefined {
    this.helpers.reset()
    this.resetSample()
    if (instance && instance.revision !== this.source.inventory.revision) throw new Error('3D asset revision changed. Reimport explicitly before editing its nodes.')
    const native = instance?.native
    if (native) {
      const clip = this.source.clips[Number(native.clipId.slice(1))]
      if (!clip || native.outMs > clip.duration * 1000 + .001) throw new Error('Native 3D clip or range is missing from this asset revision.')
      const action = this.mixer.clipAction(clip); action.reset().setLoop(LoopOnce, 1); action.clampWhenFinished = true; action.play()
      this.mixer.setTime(Math.min(native.outMs, Math.max(native.inMs, native.timeMs)) / 1000)
    }
    for (const [id, pose] of Object.entries(instance?.nodes ?? {})) {
      const node = this.nodes.get(id), baseline = this.baselines.get(id)
      if (!node || !baseline) throw new Error('A 3D node reference is missing from this asset revision.')
      for (const field of ['position', 'rotation', 'scale'] as const) for (const axis of ['x', 'y', 'z'] as const) {
        if (pose[field][axis] !== baseline[field][axis]) {
          if (native && this.source.inventory.clips[Number(native.clipId.slice(1))].channels.some(c => c.nodeId === id && c.field === field)) throw new Error('This node channel belongs to a native clip. Disable the native clip before authoring its pose.')
          node[field][axis] = field === 'rotation' ? MathUtils.degToRad(pose[field][axis]) : pose[field][axis]
        }
      }
      node.visible = pose.visible && (inspection || pose.renderable !== false)
      node.userData.choronoFrozen = pose.frozen === true

    }
    if (explode) this.explodeOffsets.forEach((offset, node) => node.position.addScaledVector(offset, explode))
    this.samplePlacement(instance, inspection, instanceId, stacks, rest, uvTexturePreview)
    if (instance?.rig) assertModelRigInventory(instance, this.source.inventory)
    if (instance?.face) assertModelFaceInventory(instance, this.source.inventory)
    if (instance?.poseDriver) assertModelPoseDriverInventory(instance, this.source.inventory)
    if (instance?.jointRotations) {
      const offset = new Quaternion()
      for (const [id, q] of Object.entries(instance.jointRotations)) {
        const bone = this.getNode(id)
        if (!bone || bone.type !== 'Bone') throw new Error('A character pose references a missing imported bone.')
        bone.quaternion.multiply(offset.set(q.x, q.y, q.z, q.w).normalize())
      }
    }
    const saved = instance?.rig?.ik
    const test = inspection && preview?.instanceId === instanceId && preview.revision === this.source.inventory.revision
      ? preview : undefined
    const face = test?.face ?? instance?.face
    if (face) this.limitedEyes = applyModelFace(face, id => this.getNode(id))
    this.helpers.apply(this.root,face)
    const nodeFor = (id: string) => this.getNode(id)
    const guides = test ? applyModelRigPreview(this.placement, nodeFor, test, saved, face, frameModel)
      : saved ? applyModelIk(this.placement, this.getNode(saved.tipId), saved,frameModel) : undefined
    const invalidSolve = guides?.status === 'unsupported-transform' || guides?.status === 'degenerate-chain'
    if (!test && saved && (!guides || !inspection && invalidSolve))
      throw new Error('Saved 3D IK requires a valid chain with positive, uniform transforms.')
    if (instance?.poseDriver && !invalidSolve && (guides || !test?.ik)) {
      this.poseDriverMeasurement = applyModelPoseDriver(
        instance.poseDriver, nodeFor, test?.rotations, test?.face && modelFaceJointIds(test.face),
      )
    }
    return guides
  }
  /** Read one validated revision-bound frame in glTF-local units. Baked
   * channels replace all sampled node transforms and morph weights before
   * skinning. The native mixer, joint offsets, face and IK are bypassed. */
  sampleBaked(instance: ModelContentInstance, frame: BakedCharacterFrame, stacks?: ModelTextureStackContext): void {
    const inventory = this.source.inventory
    if (frame.revision !== inventory.revision || instance.revision !== frame.revision
      || frame.nodes.length !== inventory.nodes.length || frame.values.length !== bakedCharacterStride(frame.nodes))
      throw new Error('Baked character frame belongs to a different 3D asset revision.')
    this.helpers.reset()
    this.resetSample()
    let offset = 0
    for (let i = 0; i < frame.nodes.length; i++) {
      const { id, morphs } = frame.nodes[i], info = inventory.nodes[i], node = this.nodes.get(id)
      if (!node || info.id !== id || (info.morphTargets?.length ?? 0) !== morphs)
        throw new Error('Baked character channels do not match the decoded model.')
      node.position.fromArray(frame.values, offset)
      node.quaternion.fromArray(frame.values, offset + 3).normalize()
      node.scale.fromArray(frame.values, offset + 7)
      node.visible = frame.values[offset + 10] === 1
      if (morphs && node instanceof Mesh && node.morphTargetInfluences)
        for (let m = 0; m < morphs; m++) node.morphTargetInfluences[m] = frame.values[offset + BAKED_TRANSFORM_STRIDE + m]
      offset += BAKED_TRANSFORM_STRIDE + morphs
    }
    this.samplePlacement(instance, false, 'primary', stacks)
    // Interpolate solved weights. Evaluating the jaw gate a second time
    // would attenuate a corrective field twice during offline playback.
    const ids = Object.keys(instance.face?.helpers ?? {})
    const weights = frame.helperWeights ?? {}
    if (ids.length !== Object.keys(weights).length || Object.entries(weights).some(([id, v]) =>
      !ids.includes(id) || !Number.isFinite(v) || v < 0 || v > 1))
      throw Error('Baked helper weights do not match the character.')
    if (ids.length) this.helpers.apply(this.root, instance.face, false, frame.helperWeights)
  }
  /** Reset owned nodes and unbind the previous frame's native mixer action. */
  private resetSample(): void {
    if (this.disposed) throw new Error('Expired 3D pose.')
    this.limitedEyes = []
    this.poseDriverMeasurement = undefined
    this.mixer.stopAllAction()
    for (const r of this.rest) {
      r.node.position.copy(r.position); r.node.quaternion.copy(r.quaternion); r.node.scale.copy(r.scale); r.node.visible = r.visible
      r.node.userData.choronoFrozen = false
      if (r.morph && r.node instanceof Mesh && r.node.morphTargetInfluences) r.node.morphTargetInfluences.splice(0, r.morph.length, ...r.morph)
    }
  }
  /** Compose actor placement and sample existing static materials without
   * touching any imported node or issuing renderer work. */
  private samplePlacement(instance: ModelContentInstance | undefined, inspection: boolean, instanceId: string,
    stacks?: ModelTextureStackContext, rest?: ModelUvFaceTarget, uvTexturePreview?: ModelUvTexturePreview): void {
    this.placement.position.set(instance?.position.x ?? 0, instance?.position.y ?? 0, instance?.position.z ?? 0)
    this.placement.rotation.set(...(['x', 'y', 'z'] as const).map(k => MathUtils.degToRad(instance?.rotation[k] ?? 0)) as [number, number, number])
    this.placement.scale.setScalar((instance?.scale ?? 1) * (instance?.calibration?.metersPerNormalizedUnit ?? 1))
    this.placement.visible = instance?.visible !== false && (inspection || instance?.renderable !== false)
    this.placement.userData.choronoFrozen = instance?.frozen === true
    this.materials.sample(instance, instanceId, stacks, rest, uvTexturePreview)
  }
  /** Release only pose-owned material/skeleton state, never shared geometry,
   * textures, source bitmaps or another composition slot's bones. Idempotent. */
  dispose(): void {
    if (this.disposed) return
    this.disposed = true; this.mixer.stopAllAction(); this.mixer.uncacheRoot(this.root)
    this.root.traverse(n => { if (n instanceof SkinnedMesh) n.skeleton.dispose() })
    this.helpers.dispose()
    this.materials.dispose(); this.placement.removeFromParent(); this.placement.clear(); this.reservation.release()
  }
}
