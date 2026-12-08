import { expect, it } from 'vitest'
import { emptyScene } from '../defaults'
import { initHistory } from '../editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '../editor/session/GameWorkspace'
import { makeSessionProject, readSessionProject } from '../editor/session/SessionProject'
import { applyGameCollisionDraft, createGameCollisionShape, gameCollisionDraftIssue, readGameCollisionTarget,
  type GameCollisionShape, type GameCollisionTargetRequest } from './collisionAuthoring'
import { resolveLevelEntities } from './project'
import { placeGameSceneModule } from './presentation/sceneModules'
import { GameSession } from './runtime'
import type { EntityDefinition, GameProjectSourceV1, GameTransform2D, SceneEntity } from './types'

const request = { scope: 'instance', levelId: 'level', entityId: 'wall' } satisfies GameCollisionTargetRequest
const box = { id: 'box', type: 'boxCollider2d', width: 10, height: 12 } as const
const sensor = { id: 'sensor', type: 'trigger2d', width: 10, height: 12, priority: 3 } as const

/** Produce an Actor with a centered planar frame and overridable local pose. */
function actor(id: string, components: SceneEntity['components'] = [], pose: Partial<GameTransform2D> = {}): SceneEntity {
  return { id, name: id, components, transform: { x: 45, y: 60, rotation: 0, scaleX: 1, scaleY: 1, ...pose } }
}

/** A plain Level fixture with no implicit Game startup or behavior assets. */
function project(entities: readonly SceneEntity[], definitions: readonly EntityDefinition[] = []): GameProjectSourceV1 {
  return { version: 1, games: [], levels: [{ id: 'level', name: 'Level', width: 200, height: 150, entities, spawns: [], exits: [] }], definitions }
}

it('stages Fit and a new Sensor, publishes once, and preserves shape IDs when reopened', () => {
  const source = project([actor('wall', [box])])
  const baseline = readGameCollisionTarget(source, request)
  const draft: readonly GameCollisionShape[] = [
    { ...baseline.rows[0].shape, width: 96, height: 64 },
    { ...createGameCollisionShape('trigger2d', 'new-sensor'), width: 24, height: 16 },
  ]
  expect(gameCollisionDraftIssue(source, baseline, draft)).toBeUndefined()
  expect(source.levels[0].entities[0].components).toEqual([box])
  const history = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Source', () => source))
  const applied = dispatchGameCommand(history, makeGameCommand('Apply collision', current => applyGameCollisionDraft(current!, baseline, draft)))
  const undone = stepGameHistory(applied, 'undo')
  expect(undone.gameWorkspace?.present).toBe(source)
  expect(stepGameHistory(undone, 'redo').gameWorkspace?.present).toBe(applied.gameWorkspace?.present)
  const reopened = readSessionProject(JSON.parse(JSON.stringify(makeSessionProject(applied, 'collision-test')))).history
  expect(reopened.gameWorkspace?.present?.levels[0].entities[0].components).toEqual(draft)
})

it('commits both definition dimensions in one revision while preserving instance differences', () => {
  const definition = { id: 'shared', name: 'Wall', revision: 6, components: [box] }
  const instance = { ...actor('wall'), definitionId: definition.id }
  const sibling = { ...actor('other', [], { scaleX: -2, scaleY: 3 }), definitionId: definition.id,
    componentFieldOverrides: [{ field: 'boxCollider2d.width', value: 14 }] } satisfies SceneEntity
  const starter = project([instance], [definition])
  const source: GameProjectSourceV1 = { ...starter, levels: [starter.levels[0],
    { ...starter.levels[0], id: 'second-level', name: 'Second level', entities: [sibling] }] }
  const baseline = readGameCollisionTarget(source, { ...request, scope: 'definition' })
  const applied = applyGameCollisionDraft(source, baseline, [{ ...box, width: 24, height: 30 }])
  expect(applied.definitions[0]).toEqual({ ...definition, revision: 7, components: [{ ...box, width: 24, height: 30 }] })
  expect(applied.levels[1].entities[0]).toBe(sibling)
  const frames = applied.levels.map(level => new GameSession(resolveLevelEntities(applied, level)).frame)
  expect(frames.map(frame => frame.actors[0].collider)).toEqual([{ width: 24, height: 30 }, { width: 28, height: 90 }])
  expect(gameCollisionDraftIssue(applied, baseline, [{ ...box, width: 24 }])).toMatch(/source.*changed/)
})

it('keeps scene edits sparse and resumes inheritance when a value returns to the source', () => {
  const definition = { id: 'shared', name: 'Wall', revision: 1, components: [box] }
  const source = project([{ ...actor('wall'), definitionId: definition.id }], [definition])
  const baseline = readGameCollisionTarget(source, request)
  const edited = applyGameCollisionDraft(source, baseline, [{ ...box, width: 18, height: 22 }])
  expect(edited.definitions[0]).toBe(definition)
  expect(edited.levels[0].entities[0]).toMatchObject({ components: [], componentFieldOverrides: [
    { field: 'boxCollider2d.width', value: 18 }, { field: 'boxCollider2d.height', value: 22 },
  ] })
  const inherited = readGameCollisionTarget(edited, request)
  expect(inherited.rows[0]).toMatchObject({ inherited: true, overridden: true })
  const reverted = applyGameCollisionDraft(edited, inherited, [{ ...box, height: 22 }])
  expect(reverted.levels[0].entities[0].componentFieldOverrides).toEqual([{ field: 'boxCollider2d.height', value: 22 }])
  const shared = readGameCollisionTarget(edited, { ...request, scope: 'definition' })
  expect(gameCollisionDraftIssue(edited, shared, [])).toMatch(/local collision differences/)
})

it('converts a legacy full override when restoring its shared collision dimension', () => {
  const definition = { id: 'shared', name: 'Wall', revision: 1, components: [box] }
  const local = { ...box, id: 'local-box', width: 18, height: 20 }
  const source = project([{ ...actor('wall', [local]), definitionId: definition.id }], [definition])
  const baseline = readGameCollisionTarget(source, request)
  expect(baseline.rows[0]).toMatchObject({ inherited: false, overridden: true })
  const edited = applyGameCollisionDraft(source, baseline, [{ ...local, width: 10, height: 24 }])
  expect(edited.definitions[0]).toBe(definition)
  expect(edited.levels[0].entities[0]).toMatchObject({ components: [], componentFieldOverrides: [
    { field: 'boxCollider2d.height', value: 24 },
  ] })
  expect(readGameCollisionTarget(edited, request).rows[0].shape).toEqual({ ...box, height: 24 })
})

it('treats omitted default Sensor priority as unchanged during a width edit', () => {
  const definition = { id: 'shared', name: 'Wall', revision: 1, components: [{ ...sensor, priority: 0 }] }
  const source = project([{ ...actor('wall'), definitionId: definition.id }], [definition])
  const baseline = readGameCollisionTarget(source, request)
  const { priority: _priority, ...omitted } = sensor
  expect(applyGameCollisionDraft(source, baseline, [omitted as GameCollisionShape])).toBe(source)
  const changed = applyGameCollisionDraft(source, baseline, [{ ...omitted, width: 50 } as GameCollisionShape])
  expect(changed.levels[0].entities[0].componentFieldOverrides).toEqual([{ field: 'trigger2d.width', value: 50 }])
})

it('rejects non-axis-aligned linked geometry and a stale ancestor pose without altering source', () => {
  const definition = { id: 'shared', name: 'Wall', revision: 1, components: [] }
  const source = project([{ ...actor('wall'), definitionId: definition.id },
    { ...actor('tilted', [], { rotation: 30 }), definitionId: definition.id }], [definition])
  const baseline = readGameCollisionTarget(source, { ...request, scope: 'definition' })
  expect(gameCollisionDraftIssue(source, baseline, [box])).toMatch(/Level \/ tilted: Rotated boxes/)
  expect(source.definitions[0]).toBe(definition)
  const child = { ...actor('wall', [box]), parentId: 'parent' }
  const parent = actor('parent')
  const withParent = project([child, parent])
  const childBaseline = readGameCollisionTarget(withParent, request)
  const moved = project([child, { ...parent, transform: { ...parent.transform, x: 70 } }])
  expect(gameCollisionDraftIssue(moved, childBaseline, [{ ...box, width: 21 }])).toMatch(/world pose changed/)
})

it('rejects collision on an affected definition instance attached to the moving Player', () => {
  const definition = { id: 'shared', name: 'Wall', revision: 1, components: [] }
  const player = actor('player', [{ ...box, id: 'body' }, { id: 'motion', type: 'player2d', speed: 100 }])
  const source = project([{ ...actor('wall'), definitionId: definition.id }, player,
    { ...actor('moving-child'), definitionId: definition.id, parentId: player.id }], [definition])
  const baseline = readGameCollisionTarget(source, { ...request, scope: 'definition' })
  expect(gameCollisionDraftIssue(source, baseline, [box])).toMatch(/Moving trigger or secondary collider.*moving-child/)
  expect(gameCollisionDraftIssue(source, baseline, [sensor])).toMatch(/Moving trigger or secondary collider.*moving-child/)
})

it('keeps visual Scene Module templates placeable while allowing instance collision', () => {
  const visual = { id: 'visual', type: 'visual2d', compositionId: 'comp' } as const
  const definition = { id: 'shared', name: 'Wall', revision: 1, components: [visual] }
  const root = { ...actor('wall'), definitionId: definition.id }
  const source: GameProjectSourceV1 = { ...project([root], [definition]), sceneModules: [
    { id: 'module', name: 'Modular wall', version: 1, members: [{ id: 'member', name: root.name, transform: root.transform, definitionId: definition.id }] },
  ] }
  const attached = placeGameSceneModule(source, 'level', 'module', { x: 100, y: 60 }, new Set(['comp']), () => 'placed')
  const shared = readGameCollisionTarget(attached, { ...request, scope: 'definition' })
  expect(gameCollisionDraftIssue(attached, shared, [box])).toMatch(/Scene Module Modular wall requires a visual-only definition/)
  const member = readGameCollisionTarget(attached, { ...request, entityId: 'placed' })
  const applied = applyGameCollisionDraft(attached, member, [box])
  expect(applied.definitions[0]).toBe(definition)
  expect(applied.levels[0].entities[1].components).toEqual([box])
})

it('explains required-provider removal and keeps candidate identity and schema errors atomic', () => {
  const player = { id: 'motion', type: 'player2d', speed: 40 } as const
  const source = project([actor('wall', [box, player])])
  const baseline = readGameCollisionTarget(source, request)
  expect(baseline.rows[0].removeIssue).toMatch(/requires Box collider/)
  expect(gameCollisionDraftIssue(source, baseline, [])).toMatch(/requires Box collider/)
  expect(gameCollisionDraftIssue(source, baseline, [box, { ...sensor, id: box.id }])).toMatch(/identities/)
  expect(gameCollisionDraftIssue(source, baseline, [{ ...box, height: 0 }])).toMatch(/Invalid collider height/)
  expect(applyGameCollisionDraft(source, baseline, [box])).toBe(source)
})

it('feeds Box and Sensor edits to the real movement and contact solver', () => {
  const player = actor('player', [{ ...box, id: 'body', width: 4, height: 4 }, { id: 'motion', type: 'player2d', speed: 1200 }], { x: 20 })
  const source = project([actor('wall'), player])
  const target = readGameCollisionTarget(source, request)
  const wall = applyGameCollisionDraft(source, target, [box])
  const passThrough = applyGameCollisionDraft(source, target, [sensor])
  const solidRun = new GameSession(resolveLevelEntities(wall, wall.levels[0]))
  solidRun.input.setTouchMove(1, 0)
  const stopped = solidRun.step()
  expect(stopped.actors[1].x).toBeCloseTo(38)
  expect(stopped.events).toEqual([])
  const sensorRun = new GameSession(resolveLevelEntities(passThrough, passThrough.levels[0]))
  sensorRun.input.setTouchMove(1, 0)
  expect(sensorRun.step().events).toEqual([{ tick: 1, type: 'enter', targetId: 'wall', actorId: 'player' }])
  const exited = sensorRun.step()
  expect(exited.actors[1].x).toBeCloseTo(60)
  expect(exited.events).toEqual([{ tick: 2, type: 'exit', targetId: 'wall', actorId: 'player' }])
})

it('rejects newly blocked spawn geometry and allows repair of one existing startup diagnostic', () => {
  const motion = { id: 'motion', type: 'player2d', speed: 40 } as const
  const body = { ...box, id: 'body', width: 4, height: 4 }
  const player = actor('player', [body, motion], { x: 20 })
  const source = project([actor('wall', [box]), player])
  const target = readGameCollisionTarget(source, request)
  expect(gameCollisionDraftIssue(source, target, [{ ...box, width: 50 }])).toMatch(/player starts inside a solid box/)

  const playerRequest = { ...request, entityId: 'player' }
  const nearEdge = project([actor('player', [body, motion], { x: 8 })])
  const playerTarget = readGameCollisionTarget(nearEdge, playerRequest)
  expect(gameCollisionDraftIssue(nearEdge, playerTarget, [{ ...body, width: 18 }])).toMatch(/player starts outside the level bounds/)

  const legacy = project([actor('wall', [box], { x: 10 }), actor('player', [{ ...body, width: 18 }, motion], { x: 8 })])
  const legacyTarget = readGameCollisionTarget(legacy, playerRequest)
  const partiallyRepaired = applyGameCollisionDraft(legacy, legacyTarget, [body])
  expect(() => new GameSession(resolveLevelEntities(partiallyRepaired, partiallyRepaired.levels[0]))).toThrow(/player starts inside a solid box/)
})
