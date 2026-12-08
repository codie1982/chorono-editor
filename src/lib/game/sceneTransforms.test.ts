import { expect, it } from 'vitest'
import { emptyScene } from '../defaults'
import { initHistory } from '../editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '../editor/session/GameWorkspace'
import { resolveLevelEntities } from './project'
import { createGameLevelSession } from './runtime'
import { gameSceneTransformFrame, planGameSceneTransform, resolveGameSceneTransformSelection } from './sceneTransforms'
import type { GameProjectSourceV1, GameTransform2D, SceneEntity } from './types'
import { assertGameProject } from './validation'

/** A lightweight authored Actor with default planar scale and orientation. */
function actor(name: string, pose: Partial<GameTransform2D> = {}, parentId?: string): SceneEntity {
  return { id: name.replaceAll(' ', '-'), name, ...(parentId && { parentId }), components: [],
    transform: { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, ...pose } }
}

/** A valid one-level source for independent scene transforms. */
function project(...entities: SceneEntity[]): GameProjectSourceV1 {
  return { version: 1, definitions: [], games: [{ id: 'game', name: 'Game', levelIds: ['level'], entryLevelId: 'level' }],
    levels: [{ id: 'level', name: 'Level', width: 200, height: 200, entities, spawns: [], exits: [] }] }
}

it('moves +10 world X under a 90° parent using only the selected root and one undo record', () => {
  const parent = actor('Parent', { x: 20, y: 25, rotation: 90 })
  const child = actor('Child', { x: 2, y: 3 }, parent.id)
  const leaf = actor('Leaf', { x: 4, y: 5 }, child.id)
  const source = project(parent, child, leaf)
  const planned = planGameSceneTransform(source, 'level', child.id, { kind: 'move', space: 'world', delta: { x: 10, y: 0 } })
  const [sameParent, moved, sameLeaf] = planned.source.levels[0].entities
  expect(sameParent).toBe(parent)
  expect(sameLeaf).toBe(leaf)
  expect(moved.transform.x).toBeCloseTo(2, 10)
  expect(moved.transform.y).toBeCloseTo(-7, 10)
  expect(moved.id).toBe(child.id)
  expect(planned.entities).toEqual(resolveLevelEntities(planned.source, planned.source.levels[0]).entities.slice(1))
  expect(planned.entities.map(entity => entity.transform.x)).toEqual([27, 22])
  expect(planned.entities.map(entity => entity.transform.y)).toEqual([27, 31])
  expect(planned.pivotWorld).toEqual({ x: 27, y: 27 })

  const initial = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Fixture', () => source))
  const applied = dispatchGameCommand(initial, makeGameCommand('Move', current => {
    expect(current).toBe(planned.baseSource)
    return planned.source
  }))
  expect(applied.gameWorkspace!.past).toHaveLength(initial.gameWorkspace!.past.length + 1)
  const undone = stepGameHistory(applied, 'undo')
  expect(undone.gameWorkspace!.present).toBe(source)
  expect(stepGameHistory(undone, 'redo').gameWorkspace!.present).toBe(planned.source)
})

it('uses unit-length reflected local axes for Move and Pivot', () => {
  const source = project(actor('Mirror', { x: 10, y: 15, rotation: 90, scaleX: -3, scaleY: 2 }))
  const frame = gameSceneTransformFrame(source.levels[0], 'Mirror')
  expect(frame.localAxes.x.y).toBeCloseTo(-1, 10)
  expect(frame.localAxes.y.x).toBeCloseTo(-1, 10)
  const delta = { x: 4, y: 6 }, move = planGameSceneTransform(source, 'level', 'Mirror', { kind: 'move', space: 'local', delta })
  expect(move.pivotWorld.x).toBeCloseTo(4, 10)
  expect(move.pivotWorld.y).toBeCloseTo(11, 10)
  expect(move.source.levels[0].entities[0].transform.scaleX).toBe(-3)
  const pivot = planGameSceneTransform(source, 'level', 'Mirror', { kind: 'pivot', space: 'local', delta })
  const anchor = pivot.source.levels[0].entities[0].manipulationPivot2d!
  expect(anchor.x).toBeCloseTo(4 / 3, 10)
  expect(anchor.y).toBeCloseTo(3, 10)
  expect(pivot.pivotWorld.x).toBeCloseTo(move.pivotWorld.x, 10)
  expect(pivot.pivotWorld.y).toBeCloseTo(move.pivotWorld.y, 10)
})

it('round-trips the optional local pivot without changing Actor or Play geometry', () => {
  const root = actor('Root', { x: 10, y: 20, scaleX: -2 })
  const attachment = actor('Attachment', { x: 9, y: 4 }, root.id)
  attachment.components = [{ id: 'wall', type: 'boxCollider2d', width: 2, height: 3 }]
  const source = project(root, attachment)
  const staged = planGameSceneTransform(source, 'level', root.id, { kind: 'pivot', space: 'world', delta: { x: 4, y: -2 } })
  expect(staged.source.levels[0].entities[0]).toMatchObject({ transform: root.transform, manipulationPivot2d: { x: -2, y: -2 } })
  expect(staged.source.levels[0].entities[1]).toBe(attachment)
  expect(staged.entities).toEqual([])
  const reopened: unknown = JSON.parse(JSON.stringify(staged.source))
  assertGameProject(reopened)
  expect(reopened).toEqual(staged.source)
  expect(gameSceneTransformFrame(reopened.levels[0], root.id).pivotWorld).toEqual({ x: 14, y: 18 })
  const before = createGameLevelSession(source, 'level'), after = createGameLevelSession(reopened, 'level')
  expect(after.step().actors).toEqual(before.step().actors)
  before.stop()
  after.stop()

  const restored = planGameSceneTransform(reopened, 'level', root.id, { kind: 'pivot', space: 'world', delta: { x: -4, y: 2 } })
  expect(restored.source).toEqual(source)
  const invalid = structuredClone(reopened)
  invalid.levels[0].entities[0].manipulationPivot2d = { x: 1e6 + 1, y: 0 }
  expect(() => assertGameProject(invalid)).toThrow(/Invalid manipulation pivot on Root/)
})

it('holds the Actor-local pivot fixed through local rotation under a reflected parent', () => {
  const parent = actor('Parent', { scaleX: -2 })
  const root = actor('Root', { x: 10, y: 20, scaleX: -1 }, parent.id)
  root.manipulationPivot2d = { x: 2, y: 3 }
  const attachment = actor('Attachment', { x: 4 }, root.id)
  const source = project(parent, root, attachment)
  const rotated = planGameSceneTransform(source, 'level', root.id, { kind: 'rotate', space: 'local', degrees: 90 })
  expect(rotated.source.levels[0].entities[1].transform).toEqual({ x: 11, y: 25, rotation: 90, scaleX: -1, scaleY: 1 })
  expect(rotated.pivotWorld.x).toBeCloseTo(-16, 10)
  expect(rotated.pivotWorld.y).toBeCloseTo(23, 10)
  expect(rotated.entities[1].transform.x).toBeCloseTo(-22, 10)
  expect(rotated.entities[1].transform.y).toBeCloseTo(21, 10)
})

it('scales in world axes about the saved anchor while retaining the signed TRS', () => {
  const root = actor('Root', { x: 10, y: 20, rotation: 90, scaleX: -2, scaleY: 3 })
  root.manipulationPivot2d = { x: 2, y: 3 }
  const source = project(root)
  const scaled = planGameSceneTransform(source, 'level', root.id, { kind: 'scale', space: 'world', factors: { x: 2, y: 0.5 } })
  const pose = scaled.source.levels[0].entities[0].transform
  expect(pose.scaleX).toBeCloseTo(-1, 10)
  expect(pose.scaleY).toBeCloseTo(6, 10)
  expect(pose.x).toBeCloseTo(19, 10)
  expect(pose.y).toBeCloseTo(18, 10)
  expect(scaled.pivotWorld.x).toBeCloseTo(1, 10)
  expect(scaled.pivotWorld.y).toBeCloseTo(16, 10)
})

it('rotates clockwise about the world anchor and subsequently scales along the rotated local axes', () => {
  const root = actor('Root', { x: 10, y: 20, scaleX: -2 })
  root.manipulationPivot2d = { x: 2, y: 0 }
  const attachment = actor('Attachment', { x: 3, y: 1 }, root.id)
  const source = project(root, attachment)
  const rotated = planGameSceneTransform(source, 'level', root.id, { kind: 'rotate', space: 'world', degrees: 90 })
  const pose = rotated.source.levels[0].entities[0].transform
  expect(pose).toMatchObject({ x: 6, y: 24, scaleX: -2, scaleY: 1 })
  expect(pose.rotation).toBeCloseTo(90, 10)
  expect(rotated.entities[1].transform.x).toBeCloseTo(5, 10)
  expect(rotated.entities[1].transform.y).toBeCloseTo(18, 10)
  const scaled = planGameSceneTransform(rotated.source, 'level', root.id, { kind: 'scale', space: 'local', factors: { x: 0.5, y: 2 } })
  const scaledPose = scaled.source.levels[0].entities[0].transform
  expect(scaledPose.x).toBeCloseTo(6, 10)
  expect(scaledPose.y).toBeCloseTo(22, 10)
  expect(scaledPose).toMatchObject({ rotation: pose.rotation, scaleX: -1, scaleY: 2 })
  expect(scaled.entities[1].transform.x).toBeCloseTo(4, 10)
  expect(scaled.entities[1].transform.y).toBeCloseTo(19, 10)
  expect(scaled.pivotWorld.x).toBeCloseTo(6, 10)
  expect(scaled.pivotWorld.y).toBeCloseTo(20, 10)
})

it('shares capability validation across tools and absolute Inspector edits and keeps legacy data repairable', () => {
  const root = actor('Root')
  const child = { ...actor('Child', {}, root.id), definitionId: 'shared' }
  const source: GameProjectSourceV1 = { ...project(root, child), definitions: [{ id: 'shared', name: 'Shared', revision: 1,
    components: [{ id: 'box', type: 'boxCollider2d', width: 4, height: 6 }] }] }
  const before = structuredClone(source)
  expect(() => planGameSceneTransform(source, 'level', root.id, { kind: 'rotate', space: 'world', degrees: 45 }))
    .toThrow(/Rotated boxes.*Child/)
  expect(() => planGameSceneTransform(source, 'level', root.id, { kind: 'pose', transform: { ...root.transform, rotation: 45 } }))
    .toThrow(/Rotated boxes.*Child/)
  expect(source).toEqual(before)
  const legacy = structuredClone(source)
  legacy.levels[0].entities[0].transform.rotation = 45
  assertGameProject(legacy)
  const repaired = planGameSceneTransform(legacy, 'level', root.id, { kind: 'pose', transform: root.transform })
  expect(repaired.source).toEqual(source)
})

it('retains the original revision for no-op transforms and rejects unsupported shear and degenerate scales', () => {
  const root = actor('Root', { rotation: 45 })
  const source = project(root)
  expect(planGameSceneTransform(source, 'level', root.id, { kind: 'move', space: 'world', delta: { x: 0, y: 0 } }).source).toBe(source)
  expect(planGameSceneTransform(source, 'level', root.id, { kind: 'pose', transform: { ...root.transform } }).source).toBe(source)
  expect(planGameSceneTransform(source, 'level', root.id, { kind: 'rotate', space: 'world', degrees: 360 }).source).toBe(source)
  expect(() => planGameSceneTransform(source, 'level', root.id, { kind: 'scale', space: 'world', factors: { x: 2, y: 1 } }))
    .toThrow(/Root requires shear/)
  expect(() => planGameSceneTransform(source, 'level', root.id, { kind: 'scale', space: 'local', factors: { x: 0, y: 1 } }))
    .toThrow(/positive and finite/)
})

it('moves a parent, its selected child and an independent attached Actor exactly once with one Undo', () => {
  const root = actor('Hull', { x: 10, y: 30, rotation: 90, scaleX: -2 })
  const child = actor('Socket', { x: 4, y: 3 }, root.id)
  const otherParent = actor('Other parent', { x: 100, y: 20, rotation: 90 })
  const peer = actor('Peer', { x: 5, y: 7, rotation: 360, scaleX: -3 }, otherParent.id)
  const source = project(root, child, otherParent, peer)
  const target = { ids: [peer.id, child.id, root.id], primaryId: child.id }
  expect(resolveGameSceneTransformSelection(source.levels[0], target)).toEqual({ roots: [root, peer], primaryRoot: root })
  const frame = gameSceneTransformFrame(source.levels[0], target)
  expect(frame).toMatchObject({ rootIds: [root.id, peer.id], primaryRootId: root.id, pivotWorld: { x: 10, y: 30 } })

  const plan = planGameSceneTransform(source, 'level', target, { kind: 'move', space: 'world', delta: { x: 10, y: 0 } })
  const [movedHull, sameSocket, sameParent, movedPeer] = plan.source.levels[0].entities
  expect([sameSocket, sameParent]).toEqual([child, otherParent])
  expect(sameSocket).toBe(child)
  expect(sameParent).toBe(otherParent)
  expect(movedHull.transform).toEqual({ ...root.transform, x: 20 })
  expect(movedPeer.transform).toMatchObject({ rotation: 360, scaleX: -3, scaleY: 1 })
  expect(movedPeer.transform.x).toBeCloseTo(5, 10)
  expect(movedPeer.transform.y).toBeCloseTo(-3, 10)
  expect(plan.entities.map(entity => [entity.id, entity.transform.x])).toEqual([[root.id, 20], [child.id, 17], [peer.id, 103]])
  const local = planGameSceneTransform(source, 'level', target, { kind: 'move', space: 'local', delta: { x: 5, y: 0 } })
  expect(local.entities.map(entity => entity.transform.y)).toEqual([25, 17, 20])

  const initial = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Fixture', () => source))
  const applied = dispatchGameCommand(initial, makeGameCommand('Move selection', () => plan.source))
  expect(applied.gameWorkspace!.past).toHaveLength(initial.gameWorkspace!.past.length + 1)
  const undone = stepGameHistory(applied, 'undo')
  expect(undone.gameWorkspace!.present).toBe(source)
  expect(stepGameHistory(undone, 'redo').gameWorkspace!.present).toBe(plan.source)
})

it('shares the primary root Local rotation through a reflected parent using one world operator', () => {
  const parent = actor('Mirrored space', { scaleX: -2 })
  const root = actor('Root', { x: 10, y: 20, scaleX: -1 }, parent.id)
  root.manipulationPivot2d = { x: 2, y: 3 }
  const peer = actor('Signed peer', { x: -12, y: 29, scaleX: -3, scaleY: 2 })
  const source = project(parent, root, peer)
  const target = { ids: [root.id, peer.id], primaryId: root.id }
  const plan = planGameSceneTransform(source, 'level', target, { kind: 'rotate', space: 'local', degrees: 90 })
  // The active parent is diag(-2, 1). Its Local +90° is a world operator
  // mapping (dx, dy) to (2 dy, -dx / 2) about the fixed pivot (-16, 23).
  const [sameParent, rotatedRoot, rotatedPeer] = plan.source.levels[0].entities
  expect(sameParent).toBe(parent)
  expect(rotatedRoot.transform).toEqual({ x: 11, y: 25, scaleX: -1, scaleY: 1, rotation: 90 })
  expect(rotatedPeer.transform.x).toBeCloseTo(-4, 10)
  expect(rotatedPeer.transform.y).toBeCloseTo(21, 10)
  expect(rotatedPeer.transform.scaleX).toBeCloseTo(-1.5, 10)
  expect(rotatedPeer.transform.scaleY).toBeCloseTo(4, 10)
  expect(rotatedPeer.transform.rotation).toBeCloseTo(-90, 10)
  expect(plan.pivotWorld.x).toBeCloseTo(-16, 10)
  expect(plan.pivotWorld.y).toBeCloseTo(23, 10)
})

it('shares primary-pivot Local scaling while preserving signs and child records', () => {
  const root = actor('Root', { x: 10, y: 20, rotation: 90, scaleX: -2 })
  root.manipulationPivot2d = { x: 3, y: 0 }
  const child = actor('Child', { x: 4 }, root.id)
  const peer = actor('Peer', { x: 14, y: 17, rotation: 90, scaleX: 3, scaleY: -1 })
  const source = project(root, child, peer)
  const target = { ids: [root.id, peer.id, child.id], primaryId: child.id }
  const plan = planGameSceneTransform(source, 'level', target, { kind: 'scale', space: 'local', factors: { x: 2, y: 0.5 } })
  // World scale is (0.5, 2) about (10, 14), independently giving peer (12, 20).
  const [scaledRoot, sameChild, scaledPeer] = plan.source.levels[0].entities
  expect(scaledRoot.transform).toEqual({ x: 10, y: 26, rotation: 90, scaleX: -4, scaleY: 0.5 })
  expect(sameChild).toBe(child)
  expect(scaledPeer.transform.x).toBeCloseTo(12, 10)
  expect(scaledPeer.transform.y).toBeCloseTo(20, 10)
  expect(scaledPeer.transform.rotation).toBeCloseTo(90, 10)
  expect(scaledPeer.transform.scaleX).toBeCloseTo(6, 10)
  expect(scaledPeer.transform.scaleY).toBeCloseTo(-0.5, 10)
  expect(plan.pivotWorld).toEqual({ x: 10, y: 14 })
  const pivotEdit = planGameSceneTransform(source, 'level', target, { kind: 'pivot', space: 'world', delta: { x: 5, y: 0 } })
  expect(pivotEdit.source.levels[0].entities[1]).toBe(child)
  expect(pivotEdit.source.levels[0].entities[2]).toBe(peer)
  expect(pivotEdit.source.levels[0].entities[0].transform).toBe(root.transform)
  expect(pivotEdit.pivotWorld).toEqual({ x: 15, y: 14 })
})

it('applies one sparse absolute field to independent roots even when it already equals the primary', () => {
  const root = actor('Primary', { x: 5, y: 7 })
  const child = actor('Child', { x: 9, y: 10 }, root.id)
  const parent = actor('Other parent', { x: 15, rotation: 90 })
  const peer = actor('Peer', { x: 12, y: 6, scaleY: -2 }, parent.id)
  const source = project(root, child, parent, peer)
  const target = { ids: [root.id, child.id, peer.id], primaryId: root.id }
  const plan = planGameSceneTransform(source, 'level', target, { kind: 'pose-fields', fields: { x: 5 } })
  expect(plan.source.levels[0].entities.slice(0, 3)).toEqual([root, child, parent])
  expect(plan.source.levels[0].entities[0]).toBe(root)
  expect(plan.source.levels[0].entities[1]).toBe(child)
  expect(plan.source.levels[0].entities[3].transform).toEqual({ ...peer.transform, x: 5 })
  expect(plan.entities.map(entity => [entity.id, entity.transform.x, entity.transform.y])).toEqual([[peer.id, 9, 5]])
  expect(planGameSceneTransform(plan.source, 'level', target, { kind: 'pose-fields', fields: { x: 5 } }).source).toBe(plan.source)
})

it('reflects every root about the primary pivot line and inherits the reflection once', () => {
  const root = actor('Root', { x: 2, y: 20 })
  root.manipulationPivot2d = { x: 3, y: 0 }
  const child = actor('Child', { x: 4, y: 1 }, root.id)
  const parent = actor('Peer parent', { x: 30, y: 20, rotation: 90 })
  const peer = actor('Peer', { x: 6, y: 1, scaleX: -2 }, parent.id)
  const source = project(root, child, parent, peer)
  const target = { ids: [peer.id, root.id, child.id], primaryId: child.id }
  const request = { kind: 'reflect', axis: 'x', pivot: 'selection' } as const
  const plan = planGameSceneTransform(source, 'level', target, request)
  expect(plan.mirrorLine).toEqual({ axis: 'x', position: 5 })
  expect(plan.pivotWorld).toEqual({ x: 5, y: 20 })
  const [reflectedRoot, sameChild, sameParent, reflectedPeer] = plan.source.levels[0].entities
  expect(reflectedRoot.transform).toEqual({ x: 8, y: 20, rotation: 0, scaleX: -1, scaleY: 1 })
  expect(reflectedRoot.manipulationPivot2d).toBe(root.manipulationPivot2d)
  expect(sameChild).toBe(child)
  expect(sameParent).toBe(parent)
  // The peer's authored parent rotates 90°. The old world origin (29, 26)
  // reflects to (-19, 26), requiring local (6, 49) and the authored X sign flip.
  expect(reflectedPeer.transform.x).toBeCloseTo(6, 10)
  expect(reflectedPeer.transform.y).toBeCloseTo(49, 10)
  expect(reflectedPeer.transform.scaleX).toBeCloseTo(2, 10)
  expect(reflectedPeer.transform.scaleY).toBeCloseTo(1, 10)
  expect(Math.abs(reflectedPeer.transform.rotation)).toBeCloseTo(180, 10)
  expect(plan.entities.map(entity => [entity.id, entity.transform.x])).toEqual([[root.id, 8], [child.id, 4], [peer.id, -19]])

  const single = planGameSceneTransform(source, 'level', root.id, { ...request, pivot: 'world' })
  expect(single.mirrorLine).toEqual({ axis: 'x', position: 0 })
  expect(single.source.levels[0].entities[0].transform).toEqual({ x: -2, y: 20, rotation: 0, scaleX: -1, scaleY: 1 })
  expect(single.source.levels[0].entities[3]).toBe(peer)
})

it('rejects any unsupported peer pose or inherited collider as one immutable batch', () => {
  const root = actor('Free root')
  const peer = actor('Peer')
  const collidable = { ...actor('Inherited sensor', {}, peer.id), definitionId: 'sensor' }
  const source: GameProjectSourceV1 = { ...project(root, peer, collidable),
    definitions: [{ id: 'sensor', name: 'Sensor source', revision: 1,
      components: [{ id: 'sensor-component', type: 'trigger2d', width: 4, height: 6, priority: 0 }] }] }
  const snapshot = structuredClone(source), target = { ids: [root.id, peer.id], primaryId: root.id }
  expect(() => planGameSceneTransform(source, 'level', target, { kind: 'rotate', space: 'world', degrees: 45 }))
    .toThrow(/Rotated boxes.*Inherited sensor/)
  expect(() => planGameSceneTransform(source, 'level', target, { kind: 'pose-fields', fields: { rotation: 45 } }))
    .toThrow(/Rotated boxes.*Inherited sensor/)
  expect(source).toEqual(snapshot)
  expect(planGameSceneTransform(source, 'level', target, { kind: 'rotate', space: 'world', degrees: 360 }).source).toBe(source)

  const sheared = project(root, actor(peer.id, { rotation: 45 }))
  expect(() => planGameSceneTransform(sheared, 'level', target, { kind: 'scale', space: 'world', factors: { x: 2, y: 1 } }))
    .toThrow(/Peer requires shear/)
  expect(() => resolveGameSceneTransformSelection(source.levels[0], { ids: [root.id, 'missing'], primaryId: root.id }))
    .toThrow(/Selected Actor no longer exists.*missing/)
  expect(() => resolveGameSceneTransformSelection(source.levels[0], { ids: [root.id], primaryId: peer.id }))
    .toThrow(/primary Actor is outside/)
})
