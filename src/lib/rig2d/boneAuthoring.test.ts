import { describe, expect, it } from 'vitest'
import { cloneSingleLayer } from '../clone/CloneSingleLayer'
import { emptyScene } from '../defaults'
import type { OverrideMap } from '../evaluator'
import { parseSceneJson } from '../format/scene/SceneJsonConverter'
import type { Vec2 } from '../geometry/CoordinateSystem'
import { resolvePlanarLayerWorldMatrix } from '../geometry/resolveLayerWorldMatrix'
import { bindMeshSkin } from '../mesh2d/skin2d/SkinBinding'
import '../registry/bootstrap'
import { newStructuredGridMesh2DLayer } from '../registry/definitions/mesh2d/Mesh2DDefinition'
import { newGroupLayer } from '../registry/definitions/scene/GroupDefinition'
import { evaluateSceneFrame } from '../runtime/evaluateSceneFrame'
import { isLayerTimelineProperty } from '../timeline/authoring/timelinePropertyScope'
import type { ChronoScene, Layer } from '../types'
import { makeCreateRigBoneCommand, makeCreateRigIKTargetCommand } from './boneAuthoring'
import { rigBoneLocalSegment } from './boneGeometry'

/** Independent affine fixture. The parent maps local (x,y) to (100−3y,200+2x). */
function chain() {
  const group = newGroupLayer()
  group.transform = { ...group.transform, x: 100, y: 200, rotationDeg: 90, scaleX: 2, scaleY: 3 }
  const initial = { ...emptyScene(), layers: [group] }
  const upper = makeCreateRigBoneCommand(initial, { parentId: group.id, start: { x: 100, y: 200 }, end: { x: 100, y: 260 } })
  const first = upper.command.execute(initial)
  const lower = makeCreateRigBoneCommand(first, { driverId: upper.boneId, start: { x: 180, y: 200 }, end: { x: 40, y: 260 } })
  return { initial, first, upper, lower, linked: lower.command.execute(first), parentId: group.id }
}

/** Compare composition pixel endpoints across the existing affine numerical tolerances. */
function near(point: Vec2, x: number, y: number) {
  expect(point.x).toBeCloseTo(x, 7)
  expect(point.y).toBeCloseTo(y, 7)
}

/** Borrow the fixture layer, failing explicitly if a command lost its stable ID. */
function layer(scene: ChronoScene, id: string) {
  const found = scene.layers.find(item => item.id === id)
  if (!found) throw new Error('Missing fixture layer')
  return found
}

/** Sample the same local segment and flat layer matrix used by the viewport. */
function segmentAt(bone: Layer, scene: ChronoScene, timeMs = 0, overrides?: OverrideMap) {
  const frame = overrides ?? evaluateSceneFrame(scene, timeMs).overrides
  const segment = rigBoneLocalSegment(bone, frame)!
  const matrix = resolvePlanarLayerWorldMatrix(bone, scene, timeMs, frame)
  return { start: matrix.applyToPoint(segment.start), end: matrix.applyToPoint(segment.end) }
}

describe('drawn 2D bones', () => {
  it('stores parent-local segment coordinates and anchors the linked bone to the exact tip', () => {
    const { initial, first, upper, lower, linked, parentId } = chain()
    const a = layer(linked, upper.boneId), b = layer(linked, lower.boneId)
    expect(a.bone2d?.length).toBeCloseTo(30)
    expect(b.bone2d?.length).toBeCloseTo(20)
    expect(b.parentId).toBe(parentId)
    expect(b.pivotLink2d?.driverId).toBe(a.id)
    near(segmentAt(a, linked).end, 100, 260)
    near(segmentAt(b, linked).start, 100, 260)
    near(segmentAt(b, linked).end, 40, 260)
    expect(lower.command.undo(linked)).toEqual(first)
    expect(lower.command.execute(lower.command.undo(linked))).toEqual(linked)
    expect(upper.command.undo(first)).toEqual(initial)
    expect(isLayerTimelineProperty(a, 'transform.rotationDeg')).toBe(true)
    expect(isLayerTimelineProperty(a, 'bone2d.length')).toBe(false)
  })

  it('adds a distinct IK target in one undo and extends from the animated lower tip', () => {
    const { linked, upper, lower } = chain()
    const ids = [lower.boneId, upper.boneId]
    const target = makeCreateRigIKTargetCommand(linked, { boneIds: ids })
    const rig = target.command.execute(linked)
    const reach = evaluateSceneFrame(rig, 0).ikDiagnostics.get(target.upperId)!
    if (reach.status === 'inactive') throw new Error(reach.reason)
    near(reach.composition.target, 40, 260)
    naturalSample(rig, target.targetId, 20, 20, 40, 240)

    const frame = evaluateSceneFrame(rig, 200, { baseOverrides: new Map([
      [`layers.${target.targetId}.transform.x`, 20], [`layers.${target.targetId}.transform.y`, 20],
    ]) }).overrides
    const hand = makeCreateRigBoneCommand(rig, { driverId: lower.boneId, start: { x: 0, y: 0 }, end: { x: 10, y: 240 }, timeMs: 200 }, frame)
    const extended = hand.command.execute(rig)
    const pose = (x: number, y: number) => evaluateSceneFrame(extended, 200, { baseOverrides: new Map([
      [`layers.${target.targetId}.transform.x`, x], [`layers.${target.targetId}.transform.y`, y],
    ]) }).overrides
    const firstPose = segmentAt(layer(extended, hand.boneId), extended, 200, pose(20, 20))
    near(firstPose.start, 40, 240)
    near(firstPose.end, 10, 240)
    const moved = segmentAt(layer(extended, hand.boneId), extended, 200, pose(40, 0))
    near(moved.start, 100, 280)
    expect(target.command.undo(rig)).toEqual(linked)
    expect(target.command.execute(target.command.undo(rig))).toEqual(rig)
    expect(() => makeCreateRigIKTargetCommand(rig, { boneIds: ids })).toThrow(/existing IK constraint/)
  })

  it('reads legacy length-only segments beside explicit chain segments without changing their source', () => {
    const { linked, lower } = chain(), legacy = structuredClone(linked)
    const bone = layer(legacy, lower.boneId)
    bone.bone2d = { schemaVersion: 1, length: 20 }
    const encoded = JSON.stringify(legacy)
    const reopened = parseSceneJson(encoded, true)
    expect(layer(reopened, lower.boneId).bone2d).toEqual({ schemaVersion: 1, length: 20 })
    expect(rigBoneLocalSegment(layer(reopened, lower.boneId))).toEqual({ start: { x: 0, y: 0 }, end: { x: 20, y: 0 } })
    expect(JSON.stringify(legacy)).toBe(encoded)
    const explicit = parseSceneJson(JSON.stringify(linked), true)
    expect(layer(explicit, lower.boneId).bone2d?.kind).toBe('segment')
    expect(layer(explicit, lower.boneId).bone2d?.length).toBeCloseTo(20, 7)
  })

  it('round-trips explicit bone geometry for skinning and independent copies', () => {
    const { linked, lower, parentId } = chain()
    const reopened = parseSceneJson(JSON.stringify(linked), true)
    const bone = layer(reopened, lower.boneId)
    const mesh = { ...newStructuredGridMesh2DLayer(), parentId }
    const binding = bindMeshSkin(mesh, reopened.layers, [bone.id]).mesh2d!.skin!.bones[0]
    expect(binding.origin).toEqual({ x: 0, y: 0 })
    near(binding.tip, 20, 0)
    expect(cloneSingleLayer(bone).clonedLayer.bone2d).toEqual(bone.bone2d)
    expect(() => cloneSingleLayer(bone, { mode: 'instance' })).toThrow(/independent Copy/)
    const invalid = { ...reopened, layers: [{ ...bone, bone2d: { schemaVersion: 1, length: 0 } }] }
    expect(() => parseSceneJson(JSON.stringify(invalid), true)).toThrow(/positive v1 segment length/)
  })

  it('rejects collapsed draws and pairs with missing or unrelated bones without writes', () => {
    const { initial, first, upper, parentId } = chain()
    expect(() => makeCreateRigBoneCommand(initial, { start: { x: 0, y: 0 }, end: { x: 0, y: 0 } })).toThrow(/distinct points/)
    const parent = layer(initial, parentId)
    const singular = { ...initial, layers: [{ ...parent, transform: { ...parent.transform, scaleX: 0 } }] }
    expect(() => makeCreateRigBoneCommand(singular, { parentId, start: { x: 0, y: 0 }, end: { x: 1, y: 0 } })).toThrow(/singular/)
    const other = makeCreateRigBoneCommand(first, { parentId, start: { x: 0, y: 0 }, end: { x: 20, y: 0 } })
    const unrelated = other.command.execute(first)
    expect(() => makeCreateRigIKTargetCommand(unrelated, { boneIds: [upper.boneId, other.boneId] })).toThrow(/adjacent/)
    expect(() => makeCreateRigIKTargetCommand(first, { boneIds: [upper.boneId, 'missing'] })).toThrow(/adjacent/)
    expect(initial.layers).toHaveLength(1)
  })
})

/** Verify the native solver tracks an independently expected composition point. */
function naturalSample(scene: ChronoScene, targetId: string, x: number, y: number, expectedX: number, expectedY: number) {
  const [reach] = Array.from(evaluateSceneFrame(scene, 200, { baseOverrides: new Map([
    [`layers.${targetId}.transform.x`, x], [`layers.${targetId}.transform.y`, y],
  ]) }).ikDiagnostics.values())
  if (reach.status === 'inactive') throw new Error(reach.reason)
  near(reach.composition.tip, expectedX, expectedY)
}
