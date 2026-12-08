import { expect, it } from 'vitest'
import { emptyScene } from '../../defaults'
import { initHistory } from '../../editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '../../editor/session/GameWorkspace'
import { makeSessionProject, readSessionProject } from '../../editor/session/SessionProject'
import { gameWorldMatrices, resolveLevelEntities } from '../project'
import { gameActorFallbackAppearance } from '../render/gameActorFallbackAppearance'
import { GameSession } from '../runtime'
import type { GameAssemblyV1, GameComponent, GameProjectSourceV1, GameTransform2D, SceneEntity } from '../types'
import { assertGameProject } from '../validation'
import { applyGameAssembly, placeGameAssembly, planGameAssembly } from './index'

const transform = { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }
const frameBox = { id: 'frame-box', type: 'boxCollider2d', width: 8, height: 34 } as const
const leafVisual = { id: 'leaf-shape', type: 'shape2d', kind: 'rectangle', width: 40, height: 8, color: '#5d9bea' } as const
const assembly: GameAssemblyV1 = {
  version: 1,
  hinge: { memberId: 'leaf', pivot: { x: -20, y: 0 }, angleDegrees: 90, initialPose: 'closed' },
  members: [
    { id: 'frame', name: 'Frame', transform, components: [frameBox] },
    { id: 'leaf', name: 'Leaf', transform: { ...transform, x: 50 }, components: [leafVisual] },
    { id: 'handle', name: 'Handle', parentId: 'leaf', transform: { ...transform, x: 16 }, components: [] },
  ],
}

/** Construct a plain authored Actor for the fixture or for an existing attachment. */
function actor(id: string, pose: Partial<GameTransform2D> = {}, components: readonly GameComponent[] = []): SceneEntity {
  return { id, name: id, transform: { ...transform, ...pose }, components }
}

/** Provide a deterministic fresh ID sequence for each command. */
function ids(prefix: string): () => string {
  let index = 0
  return () => `${prefix}-${++index}`
}

/** A minimal Game document with a named reusable root and no demo content. */
function sourceWith(definitionAssembly?: GameAssemblyV1): GameProjectSourceV1 {
  return { version: 1, games: [],
    definitions: [{ id: 'door', name: 'Door', revision: 1, components: [], assembly: definitionAssembly }],
    levels: [{ id: 'level', name: 'Level', width: 400, height: 400, entities: [], exits: [],
      spawns: [{ id: 'start', name: 'Start', x: 200, y: 200 }] }],
  }
}

/** Find a materialized member by its persistent source key. */
function member(source: GameProjectSourceV1, rootId: string, memberId: string): SceneEntity {
  return source.levels[0].entities.find(item => item.assemblyMember?.rootId === rootId && item.assemblyMember.memberId === memberId)!
}

it('resolves the fixed hinge and all children using a design-neutral member graph', () => {
  const draft: GameAssemblyV1 = { ...assembly, hinge: { ...assembly.hinge!, initialPose: 'ajar' } }
  const planned = planGameAssembly(draft)
  const matrices = gameWorldMatrices({ entities: planned })
  expect(planned.map(part => part.id)).toEqual(['frame', 'leaf', 'handle'])
  expect(planned[1].transform.rotation).toBe(45)
  expect(matrices.get('leaf')?.applyToPoint({ x: -20, y: 0 }).x).toBeCloseTo(30)
  expect(matrices.get('leaf')?.applyToPoint({ x: -20, y: 0 }).y).toBeCloseTo(0)
  expect(matrices.get('leaf')?.applyToPoint({ x: 0, y: 0 }).x).toBeCloseTo(44.142135624)
  expect(matrices.get('handle')?.applyToPoint({ x: 0, y: 0 }).y).toBeCloseTo(25.455844122)
  expect(assembly.members[1].transform.rotation).toBe(0)
  expect(() => planGameAssembly({ ...draft, members: draft.members.map(part => part.id === 'leaf'
    ? { ...part, components: [frameBox] } : part) })).toThrow(/Rotated boxes/)
})

it('materializes two ordinary Actor hierarchies without sharing runtime identities', () => {
  const base = sourceWith(assembly)
  const a = { ...actor('a', { x: 100, y: 80 }), definitionId: 'door' }
  const b = { ...actor('b', { x: 250, y: 80 }), definitionId: 'door' }
  const first = placeGameAssembly(base, 'level', a, ids('first'))
  const both = placeGameAssembly(first, 'level', b, ids('second'))
  const left = member(both, 'a', 'leaf'), right = member(both, 'b', 'leaf')
  expect(left.id).not.toBe(right.id)
  expect(left.components[0].id).not.toBe(right.components[0].id)
  expect(member(both, 'a', 'handle').parentId).toBe(left.id)
  expect(member(both, 'b', 'handle').parentId).toBe(right.id)
  expect(both.levels[0].spawns).toBe(base.levels[0].spawns)
  const level = resolveLevelEntities(both, both.levels[0])
  expect(new GameSession(level).frame.actors.find(item => item.id === left.id)).toMatchObject({ x: 150, y: 80,
    shape: { kind: 'rectangle', width: 40, height: 8, color: '#5d9bea' } })
  expect(new GameSession(level).frame.actors.find(item => item.id === right.id)?.x).toBe(300)
  expect(() => placeGameAssembly(base, 'level', a, () => 'a')).toThrow(/identities/)
  expect(() => placeGameAssembly(both, 'level', a, ids('extra'))).toThrow(/identity/)
})

it('draws physics and ordinary empty-Actor fallback art without drawing assembly anchors', () => {
  const base = sourceWith(assembly)
  const source = { ...base, levels: [{ ...base.levels[0], entities: [actor('plain')] }] }
  const root = { ...actor('root'), definitionId: 'door' }
  const placed = placeGameAssembly(source, 'level', root, ids('anchor'))
  const session = new GameSession(resolveLevelEntities(placed, placed.levels[0]))
  try {
    const frames = new Map(session.frame.actors.map(frame => [frame.name, frame]))
    expect(gameActorFallbackAppearance(frames.get('root')!)).toBeUndefined()
    expect(gameActorFallbackAppearance(frames.get('Handle')!)).toBeUndefined()
    expect(gameActorFallbackAppearance(frames.get('Frame')!)).toMatchObject({ width: 8, height: 34 })
    expect(gameActorFallbackAppearance(frames.get('plain')!)).toMatchObject({ width: 20, height: 20 })
  } finally { session.stop() }
})

it('applies one revision, propagates unchanged fields and retains independent instance differences and IDs', () => {
  const root = { ...actor('root'), definitionId: 'door' }
  const first = placeGameAssembly(sourceWith(assembly), 'level', root, ids('part'))
  const before = member(first, root.id, 'leaf')
  const edited: SceneEntity = { ...before, name: 'Local leaf', transform: { ...before.transform, y: 5 },
    components: [{ ...leafVisual, id: before.components[0].id, width: 100 }] }
  const source = { ...first, levels: [{ ...first.levels[0], entities: first.levels[0].entities.map(item => item === before ? edited : item) }] }
  const changed: GameAssemblyV1 = { ...assembly, members: assembly.members.map(part => part.id === 'leaf'
    ? { ...part, name: 'New leaf', transform: { ...part.transform, x: 66, y: 12 }, components: [{ ...leafVisual, width: 60, height: 10 }] }
    : part) }
  const history = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Open fixture', () => source))
  const applied = dispatchGameCommand(history, makeGameCommand('Apply construction', current => applyGameAssembly(current!, 'door', 1, changed, ids('apply'))))
  const next = applied.gameWorkspace!.present!
  expect(next.definitions[0].revision).toBe(2)
  expect(member(next, root.id, 'leaf')).toMatchObject({ id: before.id, name: 'Local leaf', transform: { x: 66, y: 5 },
    components: [{ ...leafVisual, id: before.components[0].id, width: 100, height: 10 }] })
  expect(member(next, root.id, 'handle').parentId).toBe(before.id)
  expect(stepGameHistory(applied, 'undo').gameWorkspace?.present).toBe(source)
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(applied, 'assembly-test')))).history.gameWorkspace!.present!
  expect(member(reopened, root.id, 'leaf')).toMatchObject({ id: before.id, assemblyMember: { rootId: 'root', memberId: 'leaf' } })
  expect(applyGameAssembly(next, 'door', 2, changed, () => { throw new Error('Unexpected allocation') })).toBe(next)
  expect(() => applyGameAssembly(next, 'door', 1, changed, ids('stale'))).toThrow(/revision/)
})

it('allows changing an assembly parent and rejects removing another Actor’s attachment', () => {
  const root = { ...actor('root'), definitionId: 'door' }
  const placed = placeGameAssembly(sourceWith(assembly), 'level', root, ids('part'))
  const leaf = member(placed, root.id, 'leaf'), handle = member(placed, root.id, 'handle')
  const changed = { ...assembly, members: assembly.members.map(part => part.id === 'handle' ? { ...part, parentId: 'frame' } : part) }
  const relinked = applyGameAssembly(placed, 'door', 1, changed, ids('new'))
  const moved = member(relinked, root.id, 'handle')
  expect(moved.id).toBe(handle.id)
  expect(moved.parentId).toBe(member(relinked, root.id, 'frame').id)
  const withAttachment = { ...placed, levels: [{ ...placed.levels[0], entities: [...placed.levels[0].entities,
    { ...actor('attachment'), parentId: leaf.id }] }] }
  const without: GameAssemblyV1 = { version: 1, members: [assembly.members[0]] }
  expect(() => applyGameAssembly(withAttachment, 'door', 1, without, ids('new'))).toThrow(/move attachment/)
  const deleted = applyGameAssembly(placed, 'door', 1, without, ids('new'))
  expect(deleted.levels[0].entities.map(item => item.id)).toEqual([root.id, member(placed, root.id, 'frame').id])
})

it('expands an existing plain root in place and rejects malformed saved links', () => {
  const base = sourceWith(assembly)
  const root = { ...actor('existing'), definitionId: 'door' }
  const outside = { ...actor('ordinary'), parentId: root.id }
  const assigning = { ...base, levels: [{ ...base.levels[0], entities: [root, outside] }] }
  const placed = placeGameAssembly(assigning, 'level', root, ids('part'), true)
  expect(placed.levels[0].entities.slice(0, 2)).toEqual([root, outside])
  expect(member(placed, root.id, 'leaf').parentId).toBe(root.id)
  expect(() => assertGameProject({ ...placed, levels: [{ ...placed.levels[0], entities: placed.levels[0].entities.map(item =>
    item.assemblyMember?.memberId === 'handle' ? { ...item, parentId: root.id } : item) }] })).toThrow(/Invalid assembly parent/)
  expect(() => assertGameProject(sourceWith())).not.toThrow()
})

it('adds assembly members to existing flat placements with one source revision', () => {
  const root = { ...actor('legacy'), definitionId: 'door' }
  const base = sourceWith()
  const source = { ...base, levels: [{ ...base.levels[0], entities: [root] }] }
  const applied = applyGameAssembly(source, 'door', 1, assembly, ids('upgrade'))
  expect(applied.definitions[0].revision).toBe(2)
  expect(applied.levels[0].entities[0]).toBe(root)
  expect(applied.levels[0].entities).toHaveLength(4)
  expect(member(applied, root.id, 'handle').parentId).toBe(member(applied, root.id, 'leaf').id)
})

it('preserves a placed member’s opaque extension identity and payload while updating its Box', () => {
  const root = { ...actor('root'), definitionId: 'door' }
  const placed = placeGameAssembly(sourceWith(assembly), 'level', root, ids('part'))
  const frame = member(placed, root.id, 'frame')
  const extension = { id: 'definition-extension', type: 'unknown', typeId: 'vendor-tool', payload: { version: 1, data: [1, 2] } } as const
  const local = { ...extension, id: 'member-extension', payload: { version: 1, data: [3, 4] } }
  const previous = { ...assembly, members: assembly.members.map(part => part.id === 'frame'
    ? { ...part, components: [frameBox, extension] } : part) }
  const source = { ...placed, definitions: [{ ...placed.definitions[0], assembly: previous }],
    levels: [{ ...placed.levels[0], entities: placed.levels[0].entities.map(entity => entity.id === frame.id
      ? { ...entity, components: [...entity.components, local] } : entity) }] }
  assertGameProject(source)
  const changed = { ...previous, members: previous.members.map(part => part.id === 'frame'
    ? { ...part, components: [{ ...frameBox, width: 20 }, extension] } : part) }
  const result = applyGameAssembly(source, 'door', 1, changed, ids('apply'))
  expect(member(result, root.id, 'frame').components).toEqual([{ ...frame.components[0], width: 20 }, local])
  expect(result.definitions[0].assembly?.members[0].components[1]).toEqual(extension)
})
