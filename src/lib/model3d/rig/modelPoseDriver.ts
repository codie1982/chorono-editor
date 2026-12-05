import { canOffsetModelJoint } from '../animation/modelCharacterPose'
import type { ModelContentInstance, ModelInventory, ModelNodeInfo, ModelVector } from '../content/types'
import { interpolateUnitQuaternion, isUnitQuaternion, type UnitQuaternion } from '../../geometry/UnitQuaternion'

/** An unsigned angle in degrees, measured between the solved bone segment and
 * a direction in the reference node's local frame. Start/end map to positions
 * 0/1 respectively. Reversing their order reverses the response. */
export interface ModelPoseMeasurement {
  readonly rootId: string
  readonly middleId: string
  readonly referenceId: string
  readonly referenceDirection: ModelVector
  readonly startDegrees: number
  readonly endDegrees: number
}

/** Local FK offsets from the sampled TRS base. Missing joints are intentional
 * and have no sample at this position. The driver never owns rest or bind data. */
export interface ModelPoseDriverSample {
  readonly position: number
  readonly joints: Readonly<Record<string, UnitQuaternion>>
}

/** One pose driver on one imported instance. Resource data and current
 * evaluation values are derived. Use immutable source edits for cache reuse. */
export interface ModelPoseDriver {
  readonly version: 1
  readonly assetRevision: string
  readonly measurement: ModelPoseMeasurement
  readonly hold: number
  readonly holdPosition: number
  readonly samples: readonly ModelPoseDriverSample[]
}

export const MAX_MODEL_POSE_DRIVER_SAMPLES = 32
const MAX_DRIVEN_JOINTS = 64
const DIRECTION_EPSILON = 1e-8

type JointSample = { position: number; rotation: UnitQuaternion }
const plans = new WeakMap<readonly ModelPoseDriverSample[], {
  readonly ids: ReadonlySet<string>
  readonly channels: readonly (readonly [string, readonly JointSample[]])[]
}>()
const inventoryNodes = new WeakMap<ModelInventory, ReadonlyMap<string, ModelNodeInfo>>()

const record = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
const inRange = (value: unknown, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max

/** Verify portable shape and ownership before resources are decoded. A newly
 * configured driver may have no samples. Claimed joints cannot also have a
 * local quaternion offset, and changes of asset require explicit rebind. */
export function assertModelPoseDriver(instance: ModelContentInstance): void {
  const driver = instance.poseDriver
  if (driver === undefined) return
  const idExists = (id: unknown): id is string =>
    typeof id === 'string' && /^n\d+$/.test(id) && Object.hasOwn(instance.nodes, id)
  if (!record(driver) || Object.keys(driver).length !== 6 || driver.version !== 1
    || driver.assetRevision !== instance.revision || !inRange(driver.hold, 1) || !inRange(driver.holdPosition, 1)
    || !Array.isArray(driver.samples) || driver.samples.length > MAX_MODEL_POSE_DRIVER_SAMPLES)
    throw new Error('Invalid or stale 3D pose driver.')

  const measurement = driver.measurement
  if (!record(measurement) || Object.keys(measurement).length !== 6
    || !idExists(measurement.rootId) || !idExists(measurement.middleId) || !idExists(measurement.referenceId)
    || measurement.rootId === measurement.middleId
    || !inRange(measurement.startDegrees, 180) || !inRange(measurement.endDegrees, 180)
    || measurement.startDegrees === measurement.endDegrees
    || !isModelPoseDirection(measurement.referenceDirection))
    throw new Error('Choose a valid bone segment, reference direction and distinct angle limits for the pose driver.')

  const outputs = new Set<string>()
  const previousOwners = { ...instance, poseDriver: undefined }
  let previous = -1
  for (const sample of driver.samples) {
    if (!record(sample) || Object.keys(sample).length !== 2 || !inRange(sample.position, 1)
      || sample.position <= previous || !record(sample.joints) || !Object.keys(sample.joints).length)
      throw new Error('Pose samples need distinct ascending positions and at least one joint.')
    previous = sample.position
    for (const [id, rotation] of Object.entries(sample.joints)) {
      if (!idExists(id) || !isUnitQuaternion(rotation)) throw new Error('Invalid pose driver joint or local quaternion.')
      if (id === measurement.rootId || id === measurement.middleId || id === measurement.referenceId)
        throw new Error('A driven joint cannot feed its own pose measurement.')
      if (!canOffsetModelJoint(previousOwners, id) || Object.hasOwn(instance.jointRotations ?? {}, id))
        throw new Error('A driven joint already has a rotation owner. Clear its saved offsets or conflicting binding before teaching it.')
      outputs.add(id)
    }
    if (outputs.size > MAX_DRIVEN_JOINTS) throw new Error('A pose driver can control up to 64 joints.')
  }
}

/** The authored direction is dimensionless and its magnitude is irrelevant.
 * Require a finite length above the same cutoff as the measuring evaluator. */
function isModelPoseDirection(value: unknown): value is ModelVector {
  if (!record(value) || Object.keys(value).length !== 3) return false
  const { x, y, z } = value
  if (typeof x !== 'number' || typeof y !== 'number' || typeof z !== 'number') return false
  const length = Math.hypot(x, y, z)
  return Number.isFinite(length) && length > DIRECTION_EPSILON
}

/** Verify the exact decoded bone segment and reject same-frame feedback via
 * ancestors. A local rotation at the IK tip can drive the hand because the
 * existing solver reads the tip position, which its own rotation cannot move. */
export function assertModelPoseDriverInventory(instance: ModelContentInstance, inventory: ModelInventory): void {
  const driver = instance.poseDriver
  if (!driver) return
  const { rootId, middleId, referenceId } = driver.measurement
  let nodes = inventoryNodes.get(inventory)
  if (!nodes) {
    nodes = new Map(inventory.nodes.map(node => [node.id, node]))
    inventoryNodes.set(inventory, nodes)
  }
  if (inventory.revision !== driver.assetRevision || nodes.get(rootId)?.kind !== 'Bone'
    || nodes.get(middleId)?.kind !== 'Bone' || nodes.get(middleId)?.parentId !== rootId || !nodes.has(referenceId))
    throw new Error('The pose driver requires consecutive bones and a reference from the bound 3D asset.')

  const outputs = modelPoseDriverJointIds(driver)
  if (Array.from(outputs).some(id => nodes.get(id)?.kind !== 'Bone'))
    throw new Error('A pose driver output must address a bone from the bound 3D asset.')
  const tipId = instance.rig?.ik.tipId
  const inputs = [rootId, middleId, referenceId]
  const tipParent = tipId && nodes.get(tipId)?.parentId
  if (tipParent) inputs.push(tipParent)
  const visited = new Set<string>()
  for (const input of inputs) {
    for (let id: string | null | undefined = input; id && !visited.has(id); id = nodes.get(id)?.parentId) {
      if (outputs.has(id)) throw new Error('A driven joint cannot feed its own pose measurement or the upstream IK chain.')
      visited.add(id)
    }
  }
}

/** Compile per-joint lists once per immutable sample array. Animation may copy
 * the enclosing record when sampling Hold. Sparse entries change only the
 * joint channels they explicitly contain. */
function poseDriverPlan(driver: ModelPoseDriver) {
  const cached = plans.get(driver.samples)
  if (cached) return cached
  const channels = new Map<string, JointSample[]>()
  for (const sample of driver.samples) {
    for (const [id, rotation] of Object.entries(sample.joints)) {
      const channel = channels.get(id) ?? []
      channel.push({ position: sample.position, rotation })
      channels.set(id, channel)
    }
  }
  const plan = { channels: Array.from(channels), ids: new Set(channels.keys()) }
  plans.set(driver.samples, plan)
  return plan
}

/** Borrow the stable IDs written by a validated immutable driver. */
export function modelPoseDriverJointIds(driver: ModelPoseDriver): ReadonlySet<string> {
  return poseDriverPlan(driver).ids
}

/** Evaluate in one shared coordinate frame, using atan2 for stable coplanar
 * and nearly collinear directions. Degenerate or non-finite inputs have no
 * measurement. The caller retains the sampled base in that case. */
export function modelPoseDriverAngle(direction: ModelVector, referenceDirection: ModelVector): number | undefined {
  const length = Math.hypot(direction.x, direction.y, direction.z)
  const referenceLength = Math.hypot(referenceDirection.x, referenceDirection.y, referenceDirection.z)
  if (!Number.isFinite(length) || !Number.isFinite(referenceLength)
    || length <= DIRECTION_EPSILON || referenceLength <= DIRECTION_EPSILON) return undefined
  const ax = direction.x / length, ay = direction.y / length, az = direction.z / length
  const bx = referenceDirection.x / referenceLength, by = referenceDirection.y / referenceLength, bz = referenceDirection.z / referenceLength
  const cross = Math.hypot(ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx)
  return Math.atan2(cross, ax * bx + ay * by + az * bz) * 180 / Math.PI
}

const clampPosition = (value: number) => Math.max(0, Math.min(1, value))

/** Sample every claimed joint at a finite normalized position. Channels hold
 * their first/last pose outside their sampled span and interpolate between their
 * own knots. Endpoints are shared immutable quaternion values. */
export function sampleModelPoseDriverAtPosition(driver: ModelPoseDriver, position: number): Readonly<Record<string, UnitQuaternion>> {
  const amount = clampPosition(position)
  const joints: Record<string, UnitQuaternion> = {}
  for (const [id, samples] of poseDriverPlan(driver).channels) {
    const right = samples.findIndex(sample => sample.position >= amount)
    if (right <= 0) {
      joints[id] = samples[right < 0 ? samples.length - 1 : 0].rotation
      continue
    }
    const before = samples[right - 1], after = samples[right]
    const blend = (amount - before.position) / (after.position - before.position)
    joints[id] = interpolateUnitQuaternion(before.rotation, after.rotation, blend)
  }
  return joints
}

/** Map a measured finite angle to the authored position range, then mix in the
 * hold pose at the configured position. Both controls use a single joint writer. */
export function sampleModelPoseDriver(driver: ModelPoseDriver, angleDegrees: number) {
  const { startDegrees, endDegrees } = driver.measurement
  const measured = clampPosition((angleDegrees - startDegrees) / (endDegrees - startDegrees))
  const position = measured + (driver.holdPosition - measured) * driver.hold
  return { position, joints: sampleModelPoseDriverAtPosition(driver, position) }
}
