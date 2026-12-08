import { expect, it } from 'vitest'
import { resolveLevelEntities } from '../project'
import { interpolateGameActorPose } from '../render/interpolateGameActorPose'
import { prepareGameLevel, type GameActorFrame } from '../runtime/prepareLevel'
import type { GameAssemblyHinge, GameProjectSourceV1, GameTransform2D } from '../types'
import { placeGameAssembly } from './index'
import { prepareGameAssemblyMotion } from './gameAssemblyMotion'

const pose: GameTransform2D = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }
const frameBox = { id: 'fixed', type: 'boxCollider2d', width: 8, height: 34 } as const

/** Use two independent ordinary instances of the same authored assembly. */
function fixture(initialPose: GameAssemblyHinge['initialPose'] = 'closed', leftPose: Partial<GameTransform2D> = {},
  attachSensor = false) {
  const source: GameProjectSourceV1 = { version: 1, games: [], definitions: [{ id: 'definition', name: 'Assembly', revision: 1, components: [],
    assembly: { version: 1, hinge: { memberId: 'leaf', pivot: { x: -20, y: 0 }, angleDegrees: 90, initialPose }, members: [
      { id: 'frame', name: 'Frame', transform: pose, components: [frameBox] },
      { id: 'leaf', name: 'Leaf', transform: { ...pose, x: 50 }, components: [] },
      { id: 'handle', name: 'Handle', parentId: 'leaf', transform: { ...pose, x: 16 }, components: [] },
    ] } }], levels: [{ id: 'level', name: 'Level', width: 400, height: 400, entities: [], spawns: [], exits: [] }] }
  let nextId = 0
  const id = () => `part-${++nextId}`
  const first = placeGameAssembly(source, 'level', { id: 'left', name: 'Left', definitionId: 'definition', components: [],
    transform: { ...pose, x: 100, y: 80, ...leftPose } }, id)
  const both = placeGameAssembly(first, 'level', { id: 'right', name: 'Right', definitionId: 'definition', components: [],
    transform: { ...pose, x: 250, y: 80 } }, id)
  const leaf = both.levels[0].entities.find(entity => entity.assemblyMember?.rootId === 'left' && entity.assemblyMember.memberId === 'leaf')!
  const level = both.levels[0]
  const authored = attachSensor ? { ...level, entities: [...level.entities, { id: 'sensor', name: 'Attached sensor', parentId: leaf.id,
    transform: pose, components: [{ id: 'sensor-box', type: 'trigger2d' as const, width: 4, height: 4, priority: 0 }] }] } : level
  const resolved = resolveLevelEntities(both, authored)
  return { source: both, authored, resolved, leafId: leaf.id }
}

/** Locate a specific detached Actor by stable identity in a test frame. */
function actor(actors: readonly GameActorFrame[], id: string): GameActorFrame {
  return actors.find(candidate => candidate.id === id)!
}

it('moves only the active Leaf subtree and keeps the grip and interpolated pose anchored', () => {
  const { source, authored, resolved, leafId } = fixture()
  const motion = prepareGameAssemblyMotion(source, authored, resolved, new Set(['left']))
  expect(motion.hinge('left')).toEqual({ initialAngle: 0, openAngle: 90 })
  expect(motion.hinge('right')).toBeUndefined()
  const prepared = prepareGameLevel(resolved).actors
  const closed = motion.apply(prepared, () => undefined)
  const halfway = motion.apply(closed, () => 45)
  const open = motion.apply(halfway, () => 90)
  const frameId = authored.entities.find(entity => entity.assemblyMember?.rootId === 'left' && entity.assemblyMember.memberId === 'frame')!.id
  expect(actor(open, frameId)).toBe(actor(prepared, frameId))
  expect(actor(open, frameId).collider).toEqual({ width: 8, height: 34 })
  expect(motion.pointForMember('right', 'handle', 0, 0, open)).toEqual({ x: 316, y: 80 })
  expect(motion.pointForMember('left', 'absent', 0, 0, open)).toBeUndefined()
  expect(actor(open, leafId)).toMatchObject({ x: 130, y: 100, rotation: 90 })
  expect(motion.pointForMember('left', 'handle', 2, -1, open)).toEqual({ x: 131, y: 118 })
  const sampled = interpolateGameActorPose(actor(open, leafId), actor(closed, leafId), 0.5)
  for (const sample of [actor(halfway, leafId), sampled]) {
    expect(sample.rotation).toBe(45)
    expect(sample.x).toBeCloseTo(130 + 20 / Math.SQRT2)
    expect(sample.y).toBeCloseTo(80 + 20 / Math.SQRT2)
  }
  expect(motion.apply(open, () => 90)).toBe(open)
})

it('sweeps around the same anchor for mirrored parent frames and preserves the authored Ajar pose', () => {
  const { source, authored, resolved, leafId } = fixture('closed', { scaleX: -1 })
  const motion = prepareGameAssemblyMotion(source, authored, resolved, new Set(['left']))
  const open = motion.apply(prepareGameLevel(resolved).actors, () => 90)
  expect(actor(open, leafId)).toMatchObject({ x: 70, y: 100, rotation: 90, scaleY: -1 })
  expect(motion.pointForMember('left', 'leaf', -20, 0, open)).toEqual({ x: 70, y: 80 })
  expect(motion.pointForMember('left', 'handle', 0, 0, open)).toEqual({ x: 70, y: 116 })
  const attachedIds = new Set(authored.entities.filter(entity => entity.id === 'left' || entity.assemblyMember?.rootId === 'left').map(entity => entity.id))
  const moved = prepareGameLevel(resolved).actors.map(actor => attachedIds.has(actor.id) ? { ...actor, x: actor.x + 15, y: actor.y - 3 } : actor)
  expect(motion.pointForMember('left', 'handle', 0, 0, moved, 90)).toEqual({ x: 85, y: 113 })
  expect(motion.pointForMember('left', 'leaf', -20, 0, moved, 90)).toEqual({ x: 85, y: 77 })
  expect(motion.pointForMember('left', 'frame', 0, 0, moved, 90)).toEqual({ x: 115, y: 77 })
  expect(motion.pointForMember('left', 'handle', 0, 0, moved, 90)).toEqual(
    motion.pointForMember('left', 'handle', 0, 0, motion.apply(moved, () => 90)))

  const ajar = fixture('ajar')
  const angles = prepareGameAssemblyMotion(ajar.source, ajar.authored, ajar.resolved, new Set(['left']))
  expect(angles.hinge('left')).toEqual({ initialAngle: 45, openAngle: 90 })
  const initial = prepareGameLevel(ajar.resolved).actors
  const start = angles.apply(initial, () => undefined)
  expect(actor(start, ajar.leafId)).toMatchObject(actor(initial, ajar.leafId))
  const closed = angles.apply(start, () => 0)
  expect(actor(closed, ajar.leafId).x).toBeCloseTo(150)
  expect(actor(closed, ajar.leafId).y).toBeCloseTo(80)
  expect(actor(closed, ajar.leafId).rotation).toBeCloseTo(0)
})

it('rejects unsupported sweeps only when the Actor binds Move Hinge', () => {
  const distorted = fixture('closed', { scaleX: 2 })
  expect(prepareGameAssemblyMotion(distorted.source, distorted.authored, distorted.resolved, new Set()).hinge('left')).toBeUndefined()
  expect(() => prepareGameAssemblyMotion(distorted.source, distorted.authored, distorted.resolved, new Set(['left'])))
    .toThrow(/Left: hinge sweep requires equal parent scale magnitudes/)
  const attached = fixture('closed', {}, true)
  expect(() => prepareGameAssemblyMotion(attached.source, attached.authored, attached.resolved, new Set(['left'])))
    .toThrow(/Left\/Attached sensor: a moving hinge member cannot own a planar collider, trigger, or player body/)
})
