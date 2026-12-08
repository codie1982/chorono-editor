import { expect, it } from 'vitest'
import { emptyScene } from '@/lib/defaults'
import { initHistory } from '@/lib/editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '@/lib/editor/session/GameWorkspace'
import { resolveLevelEntities } from '@/lib/game/project'
import { createGameLevelSession } from '@/lib/game/runtime'
import type { GameProjectSourceV1, SceneEntity } from '@/lib/game/types'
import { planGamePlacement } from './gamePlacementTools'

/** Fixtures use parent-local, y-down design units and no entry spawn override. */
function actor(id: string, x: number, y: number, overrides: Partial<SceneEntity> = {}): SceneEntity {
  return { id, name: id, components: [], transform: { x, y, rotation: 0, scaleX: 1, scaleY: 1 }, ...overrides }
}

/** Build the smallest valid source around an explicit list of Actor fixtures. */
function project(...entities: SceneEntity[]): GameProjectSourceV1 {
  return {
    version: 1, definitions: [],
    games: [{ id: 'game', name: 'Test', levelIds: ['level'], entryLevelId: 'level' }],
    levels: [{ id: 'level', name: 'Level', width: 100, height: 100, entities, spawns: [], exits: [] }],
  }
}

it('stages the exact linked array at 2, 12 and 22, rewires each subtree and records one change', () => {
  const root = actor('root', 2, 20, { definitionId: 'shared', componentFieldOverrides: [{ field: 'boxCollider2d.width', value: 7 }] })
  const child = actor('child', 3, 0, { parentId: 'root', components: [{ id: 'sensor', type: 'trigger2d', width: 1, height: 6, priority: 0 }] })
  const external = actor('external', 90, 80)
  const base = project(root, child, external)
  const source: GameProjectSourceV1 = {
    ...base,
    definitions: [{ id: 'shared', name: 'Shared', revision: 1, components: [
      { id: 'shape', type: 'boxCollider2d', width: 5, height: 6 },
      { id: 'visual', type: 'visual2d', compositionId: 'gate-composition' },
    ] }],
    behaviorGraphs: [{ version: 1, id: 'behavior', name: 'Open', entries: { enter: 'unlock' }, nodes: [
      { id: 'unlock', type: 'branchSwitch', switchId: 'root', ifTrue: 'travel' },
      { id: 'travel', type: 'requestLevel', exitId: 'route' },
    ] }],
    levels: [{ ...base.levels[0],
      spawns: [{ id: 'start', name: 'Start', x: 70, y: 75 }],
      exits: [{ id: 'route', entityId: 'child', levelId: 'level', spawnId: 'start' }],
      behaviors: [{ entityId: 'child', graphId: 'behavior', switchId: 'external', exitId: 'route' }],
    }],
  }
  const before = structuredClone(source)
  const plan = planGamePlacement(source, 'level', 'root', { kind: 'array', count: 3, axis: 'x', spacing: 10 })
  const after = plan.source.levels[0]
  const [, , , first, firstChild, second, secondChild] = after.entities
  expect([root, first, second].map(item => item.transform.x)).toEqual([2, 12, 22])
  expect(plan).toMatchObject({ totalActors: 6, newActors: 4, newColliders: 4, rootId: 'root' })
  expect(plan.baseSource).toBe(source)
  expect(plan.entities.map(item => item.transform.x)).toEqual([12, 15, 22, 25])
  expect(plan.entities).toEqual(resolveLevelEntities(plan.source, after).entities.slice(3))
  expect(plan.entities[0].components).toContainEqual({ id: 'shape', type: 'boxCollider2d', width: 7, height: 6 })
  expect(new Set([root.id, child.id, first.id, firstChild.id, second.id, secondChild.id]).size).toBe(6)
  for (const [copy, copyChild] of [[first, firstChild], [second, secondChild]]) {
    const binding = after.behaviors!.find(item => item.entityId === copyChild.id)!
    const graph = plan.source.behaviorGraphs!.find(item => item.id === binding.graphId)!
    expect(copy.definitionId).toBe('shared')
    expect(copyChild.parentId).toBe(copy.id)
    expect(copyChild.components[0].id).not.toBe('sensor')
    expect(binding.switchId).toBe('external')
    expect(graph.id).not.toBe('behavior')
    expect(graph.nodes).toMatchObject([{ switchId: copy.id }, { exitId: binding.exitId }])
    expect(after.exits).toContainEqual({ id: binding.exitId, entityId: copyChild.id, levelId: 'level', spawnId: 'start' })
  }
  expect(source).toEqual(before)
  const history = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Fixture', () => source))
  const applied = dispatchGameCommand(history, makeGameCommand('Array', () => plan.source))
  expect(applied.gameWorkspace!.past).toHaveLength(history.gameWorkspace!.past.length + 1)
  const undone = stepGameHistory(applied, 'undo')
  expect(undone.gameWorkspace!.present).toBe(source)
  expect(stepGameHistory(undone, 'redo').gameWorkspace!.present).toBe(plan.source)
})

it('places an attached clone by world offset through a rotated parent', () => {
  const parent = actor('parent', 20, 25, { transform: { x: 20, y: 25, rotation: 90, scaleX: 2, scaleY: 2 } })
  const child = actor('child', 2, 0, { parentId: parent.id })
  const source = project(parent, child)
  const plan = planGamePlacement(source, 'level', child.id, { kind: 'clone', offset: 24 })
  const clone = plan.source.levels[0].entities[2]
  expect(plan.rootId).toBe(clone.id)
  expect(clone.parentId).toBe(parent.id)
  expect(clone.transform.y).toBeCloseTo(-12, 10)
  expect(plan.entities[0].transform.x).toBeCloseTo(44, 10)
  expect(plan.entities[0].transform.y).toBeCloseTo(29, 10)
})

it('reflects the entire hierarchy about the selected pivot without updating descendant local poses', () => {
  const parent = actor('parent', 20, 25, { transform: { x: 20, y: 25, rotation: 90, scaleX: 1, scaleY: 1 } })
  const root = actor('root', 0, 10, { parentId: parent.id })
  const child = actor('child', 3, 2, { parentId: root.id })
  const plan = planGamePlacement(project(parent, root, child), 'level', root.id, { kind: 'mirror', axis: 'x', pivot: 'selection' })
  expect(plan.mirrorLine).toEqual({ axis: 'x', position: 10 })
  expect(plan.source.levels[0].entities[2]).toBe(child)
  expect(plan.entities[0].transform.x).toBeCloseTo(10, 10)
  expect(plan.entities[1].transform.x).toBeCloseTo(12, 10)
  expect(plan.entities[1].transform.y).toBeCloseTo(28, 10)
})

it('commits the signed Mirror transform in place and collides with the reflected wall in Play', () => {
  const runner = actor('runner', 5, 10, { components: [
    { id: 'body', type: 'boxCollider2d', width: 2, height: 2 },
    { id: 'controller', type: 'player2d', speed: 1200 },
  ] })
  const wall = actor('wall', -13.5, 50, { components: [{ id: 'wall-box', type: 'boxCollider2d', width: 1, height: 100 }] })
  const sensor = actor('sensor', 20, 10, { components: [{ id: 'behind', type: 'trigger2d', width: 1, height: 6, priority: 0 }] })
  const source = project(runner, wall, sensor)
  const plan = planGamePlacement(source, 'level', wall.id, { kind: 'mirror', axis: 'x', pivot: 'world' })
  expect(plan).toMatchObject({ rootId: 'wall', totalActors: 1, newActors: 0, mirrorLine: { axis: 'x', position: 0 } })
  expect(plan.source.levels[0].entities[1]).toMatchObject({ id: 'wall', transform: { x: 13.5, y: 50, rotation: 0, scaleX: -1, scaleY: 1 } })
  expect(plan.entities).toEqual([resolveLevelEntities(plan.source, plan.source.levels[0]).entities[1]])
  const session = createGameLevelSession(plan.source, 'level')
  session.input.press('KeyD')
  expect(session.step()).toMatchObject({ events: [], actors: [{ id: 'runner', x: 12 }, { id: 'wall', collider: { width: 1, height: 100 } }, {}] })
  session.stop()
})

it('uses the saved manipulation pivot for Selection Mirror and leaves it fixed in world space', () => {
  const root = actor('root', 2, 20, { manipulationPivot2d: { x: 3, y: 0 } })
  const plan = planGamePlacement(project(root), 'level', root.id, { kind: 'mirror', axis: 'x', pivot: 'selection' })
  expect(plan.mirrorLine).toEqual({ axis: 'x', position: 5 })
  expect(plan.source.levels[0].entities[0]).toMatchObject({
    id: 'root', transform: { x: 8, scaleX: -1 }, manipulationPivot2d: { x: 3, y: 0 },
  })
})

it('leaves the source untouched when a reflection requires shear or an unsupported rotated box', () => {
  const parent = actor('parent', 20, 25, { transform: { x: 20, y: 25, rotation: 30, scaleX: 2, scaleY: 1 } })
  const source = project(parent, actor('child', 2, 0, { parentId: parent.id }))
  const before = structuredClone(source)
  const request = { kind: 'mirror', axis: 'x', pivot: 'world' } as const
  expect(() => planGamePlacement(source, 'level', 'child', request)).toThrow(/child requires shear/)
  expect(source).toEqual(before)
  const wall = actor('wall', 2, 20, {
    transform: { x: 2, y: 20, rotation: 45, scaleX: 1, scaleY: 1 },
    components: [{ id: 'wall-box', type: 'boxCollider2d', width: 2, height: 20 }],
  })
  expect(() => planGamePlacement(project(wall), 'level', wall.id, request)).toThrow(/Rotated boxes.*wall/)
})

it('bounds array allocation before committing large extension payloads', () => {
  const root = actor('root', 2, 20, { components: [{ id: 'asset', type: 'unknown', typeId: 'extension', payload: 'é'.repeat(50_000) }] })
  const source = project(root)
  expect(() => planGamePlacement(source, 'level', root.id, { kind: 'array', count: 64, axis: 'y', spacing: 1 })).toThrow(/project size limit/)
  expect(source.levels[0].entities).toEqual([root])
})
