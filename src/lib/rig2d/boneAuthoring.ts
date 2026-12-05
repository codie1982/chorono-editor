import { makeBatchCmd } from '../editor/commands-batch'
import type { EditorCommand } from '../editor/commands-keyframe'
import { makeAddLayerCmd } from '../editor/commands-layer'
import type { OverrideMap } from '../evaluator'
import { isVec2, type Vec2 } from '../geometry/CoordinateSystem'
import { Matrix2D } from '../geometry/Matrix2D'
import { resolvePlanarLayerWorldMatrix } from '../geometry/resolveLayerWorldMatrix'
import { newGroupLayer } from '../registry/definitions/scene/GroupDefinition'
import { evaluateSceneFrame } from '../runtime/evaluateSceneFrame'
import { assertLayerAncestors } from '../scene/hierarchy/assertLayerAncestors'
import type { ChronoScene, Layer } from '../types'
import { MIN_RIG_BONE_LENGTH, rigBoneLocalSegment } from './boneGeometry'
import { makePivotCommand } from './commands'
import { hasInvalidPivotLink, supportsPivotLink } from './frame'
import { length, readJoint, rotate, subtract } from './pose'
import { assertSceneStrands } from './strand2d/validation'

export interface CreateRigBoneOptions {
  readonly start: Vec2
  readonly end: Vec2
  readonly parentId?: string
  readonly driverId?: string
  readonly timeMs?: number
  readonly name?: string
}

export interface CreateRigIKTargetOptions {
  readonly boneIds: readonly string[]
  readonly timeMs?: number
}

/** Order two drawn, directly linked siblings independently of selection order.
 * The constraint command performs the separate ownership/lock admission. */
export function orderRigBonePair(scene: ChronoScene, boneIds: readonly string[]): readonly [Layer, Layer] | undefined {
  if (!Array.isArray(boneIds) || boneIds.length !== 2 || boneIds[0] === boneIds[1] || boneIds.some(id => typeof id !== 'string' || !id)) return undefined
  const a = scene.layers.find(layer => layer.id === boneIds[0]), b = scene.layers.find(layer => layer.id === boneIds[1])
  if (!a || !b || !rigBoneLocalSegment(a) || !rigBoneLocalSegment(b) || a.parentId !== b.parentId) return undefined
  if (b.pivotLink2d?.driverId === a.id) return [a, b]
  if (a.pivotLink2d?.driverId === b.id) return [b, a]
}

/** Return the exact bone endpoint in sibling-parent pixels, matching the native
 * rig's TRS and scale convention. Reject collapsed or invalid posed segments. */
function boneTipInParent(layer: Layer, frame: OverrideMap): Vec2 {
  const segment = rigBoneLocalSegment(layer, frame)
  if (!segment || !supportsPivotLink(layer)) throw new Error('Choose a drawn 2D bone.')
  const joint = readJoint(layer, frame)
  const axis = (segment.end.x - segment.start.x) * joint.sx
  const offset = rotate({ x: axis, y: 0 }, joint.angle)
  const tip = { x: joint.pivot.x + offset.x, y: joint.pivot.y + offset.y }
  if (!isVec2(tip) || length(subtract(tip, joint.pivot)) < MIN_RIG_BONE_LENGTH) {
    throw new Error('The bone has a degenerate segment in the current pose.')
  }
  return tip
}

/** Validate the parent and map flat composition pixels into its local basis.
 * An absent parent denotes scene root. Invalid or singular groups fail before
 * any source action runs, including when nested under an animated transform. */
function rigParentInverse(scene: ChronoScene, parentId: string | undefined, timeMs: number, frame: OverrideMap): Matrix2D {
  if (!parentId) return Matrix2D.identity()
  const parent = scene.layers.find(layer => layer.id === parentId)
  if (!parent || parent.type !== 'group' || parent.camera25d || parent.booleanOperation) throw new Error('Choose an editable parent group.')
  assertLayerAncestors(scene, parent, { editable: true })
  const matrix = resolvePlanarLayerWorldMatrix(parent, scene, timeMs, frame)
  const determinant = matrix.determinant()
  if (!Number.isFinite(determinant) || Math.abs(determinant) < 1e-9) throw new Error('The rig parent transform is singular.')
  return matrix.invert()
}

/** Pick the first available default name within the requested sibling set. */
function defaultBoneName(scene: ChronoScene, parentId?: string): string {
  const names = new Set(scene.layers.filter(layer => layer.parentId === parentId).map(layer => layer.name))
  let i = 1
  while (names.has(`Bone ${i}`)) i++
  return `Bone ${i}`
}

/** Prepare one undoable drawn segment from two flat composition-pixel points.
 * A supplied driver pins the start to its evaluated tip and owns the sibling
 * group. Validation precedes all writes. Command replay keeps the created ID and
 * native pivot-bind pose. With an explicit frame, no additional clock is sampled. */
export function makeCreateRigBoneCommand(scene: ChronoScene, options: CreateRigBoneOptions, overrides?: OverrideMap): { command: EditorCommand; boneId: string } {
  const { start, end, driverId, timeMs = 0 } = options
  if (!isVec2(start) || !isVec2(end) || !Number.isFinite(timeMs) || timeMs < 0) throw new Error('Use finite 2D bone coordinates and nonnegative composition time.')
  if (options.parentId !== undefined && (typeof options.parentId !== 'string' || !options.parentId)) throw new Error('Use a parent group ID.')
  if (options.name !== undefined && typeof options.name !== 'string') throw new Error('Use a text name for the bone.')
  const frame = overrides ?? evaluateSceneFrame(scene, timeMs).overrides
  const driver = driverId === undefined ? undefined : scene.layers.find(layer => layer.id === driverId)
  if (driverId !== undefined && (!driver || !rigBoneLocalSegment(driver) || hasInvalidPivotLink(scene.layers, driverId))) {
    throw new Error('Choose a valid drawn 2D bone to extend.')
  }
  if (driver) assertLayerAncestors(scene, driver, { editable: true })
  const parentId = driver ? driver.parentId : options.parentId
  if (driver && options.parentId !== undefined && options.parentId !== parentId) throw new Error('The new bone must share its driver’s parent.')
  const inverse = rigParentInverse(scene, parentId, timeMs, frame)
  const pivot = driver ? boneTipInParent(driver, frame) : inverse.applyToPoint(start)
  const endpoint = inverse.applyToPoint(end)
  const vector = subtract(endpoint, pivot), boneLength = length(vector)
  if (!isVec2(pivot) || !isVec2(endpoint) || !Number.isFinite(boneLength) || boneLength < MIN_RIG_BONE_LENGTH) {
    throw new Error('Place the bone start and end at distinct points.')
  }
  const group = newGroupLayer()
  const bone: Layer = { ...group, parentId, name: options.name?.trim() || defaultBoneName(scene, parentId),
    bone2d: { schemaVersion: 1, kind: 'segment', length: boneLength },
    transform: { ...group.transform, x: pivot.x, y: pivot.y, rotationDeg: Math.atan2(vector.y, vector.x) * 180 / Math.PI } }
  const add = makeAddLayerCmd(bone)
  const commands = [add]
  if (driver) commands.push(makePivotCommand(add.execute(scene), bone.id, { kind: 'link', driverId: driver.id }, timeMs, frame))
  return { command: makeBatchCmd('Add Bone', commands), boneId: bone.id }
}

/** Prepare one undoable IK constraint and independent target for two adjacent
 * drawn bones. The target is born at the lower bone’s current segment tip.
 * Existing pair ownership stays exclusive, and native IK supplies its bind
 * vector, bend, graph validation and runtime motion. No state is modified here. */
export function makeCreateRigIKTargetCommand(scene: ChronoScene, options: CreateRigIKTargetOptions, overrides?: OverrideMap): { command: EditorCommand; targetId: string; upperId: string } {
  const { boneIds, timeMs = 0 } = options
  if (!Number.isFinite(timeMs) || timeMs < 0) throw new Error('Use a finite, nonnegative composition time.')
  const pair = orderRigBonePair(scene, boneIds)
  if (!pair) throw new Error('Select two adjacent drawn bones in the same chain.')
  const [upper, lower] = pair
  if (scene.layers.some(layer => layer.twoBoneIK2d && (boneIds.includes(layer.id) || boneIds.includes(layer.twoBoneIK2d.lowerId)))) {
    throw new Error('Remove the existing IK constraint before using its bones in another pair.')
  }
  if (pair.some(layer => layer.footContact2d) || scene.layers.some(layer => layer.footContact2d?.pelvis?.layerId === upper.id)) {
    throw new Error('Choose bones outside the foot-contact target and pelvis controls.')
  }
  if (boneIds.some(id => hasInvalidPivotLink(scene.layers, id))) throw new Error('Repair the bone links before adding IK.')
  assertLayerAncestors(scene, upper, { editable: true })
  assertLayerAncestors(scene, lower, { editable: true })
  const frame = overrides ?? evaluateSceneFrame(scene, timeMs).overrides
  rigParentInverse(scene, upper.parentId, timeMs, frame)
  const tip = boneTipInParent(lower, frame)
  const group = newGroupLayer()
  const target: Layer = { ...group, name: `${lower.name} IK target`, parentId: upper.parentId,
    transform: { ...group.transform, x: tip.x, y: tip.y } }
  const add = makeAddLayerCmd(target), future = add.execute(scene)
  const constraint = makePivotCommand(future, upper.id, { kind: 'ik', lowerId: lower.id, targetId: target.id }, timeMs, frame)
  const prepared = constraint.execute(future)
  assertSceneStrands(prepared)
  return { command: makeBatchCmd('Add IK Target', [add, constraint]), targetId: target.id, upperId: upper.id }
}
