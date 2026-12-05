import { expect, it } from 'vitest'
import { emptyScene } from '../defaults'
import { initHistory } from '../editor/history'
import { dispatchGameCommand, makeGameCommand, stepGameHistory } from '../editor/session/GameWorkspace'
import { makeSessionProject, readSessionProject } from '../editor/session/SessionProject'
import { editGameComponents } from './componentAuthoring'
import { createGameShapeComponents, planGameComponentAddition, readGameShape2D } from './componentRegistry'
import { resolveLevelEntities } from './project'
import { drawGameShape2D } from './render/gameShape2D'
import { prepareGameLevel } from './runtime/prepareLevel'
import { assertGameProject } from './validation'
import type { GameComponent, GameProjectSourceV1, GameShape2DKind } from './types'

/** A minimal portable project with one planar Actor and no linked visual. */
function makeProject(components: readonly GameComponent[]): GameProjectSourceV1 {
  return { version: 1, games: [], definitions: [], levels: [{ id: 'level', name: 'Level', width: 400, height: 300,
    spawns: [], exits: [], entities: [{ id: 'actor', name: 'Actor', components,
      transform: { x: 100, y: 150, rotation: 0, scaleX: -2, scaleY: 1.5 } }] }] }
}

it.each<[GameShape2DKind, number, number]>([
  ['rectangle', 96, 64], ['ellipse', 80, 56], ['polygon', 64, 128 / Math.sqrt(3)], ['line', 128, 6],
])('keeps a %s and its fitted box through a portable project round trip', (kind, width, height) => {
  const components = createGameShapeComponents(kind, role => `${role}-test`)
  const initial = makeProject([])
  const history = dispatchGameCommand(initHistory(emptyScene()), makeGameCommand('Setup test project', () => initial))
  const changed = dispatchGameCommand(history, makeGameCommand('Place shape', () => makeProject(components)))
  expect(stepGameHistory(changed, 'undo').gameWorkspace?.present).toEqual(initial)
  const portable = makeSessionProject(changed, 'shape-test')
  const loaded = readSessionProject(JSON.parse(JSON.stringify(portable))).history.gameWorkspace!.present!
  expect(loaded.levels[0].entities[0].components).toEqual([
    { id: 'shape2d-test', type: 'shape2d', kind, width, height, color: '#5d9bea' },
    { id: 'boxCollider2d-test', type: 'boxCollider2d', width, height },
  ])
  const prepared = prepareGameLevel(resolveLevelEntities(loaded, loaded.levels[0]))
  expect(prepared.actors[0].shape).toEqual({ kind, width, height, color: '#5d9bea' })
  expect(prepared.actors[0].collider).toEqual({ width: width * 2, height: height * 1.5 })
})

it('rejects unsupported visual fields and conflicting render owners', () => {
  const components = createGameShapeComponents('rectangle', role => role)
  const [shape] = components
  const linked = [{ id: 'link', type: 'visual2d', compositionId: 'composition' }] as const
  expect(() => planGameComponentAddition(components, 'visual2d')).toThrow(/conflicts/)
  expect(() => planGameComponentAddition(linked, 'shape2d')).toThrow(/conflicts/)
  expect(() => createGameShapeComponents('rectangle', () => 'duplicate')).toThrow(/unique/)
  for (const patch of [{ kind: 'star' }, { width: 0 }, { height: 32769 }, { color: 'transparent' }]) {
    expect(() => assertGameProject(makeProject([{ ...shape, ...patch } as GameComponent]))).toThrow(/Invalid shape2d/)
  }
})

it('reverts one inherited visual field and preserves the other local shape settings', () => {
  const original = makeProject(createGameShapeComponents('line', role => role))
  const [level] = original.levels
  const [actor] = level.entities
  const shared = createGameShapeComponents('ellipse', role => `shared-${role}`)
  const linked: GameProjectSourceV1 = { ...original,
    definitions: [{ id: 'shared', name: 'Shared shape', revision: 1, components: shared }],
    levels: [{ ...level, entities: [{ ...actor, definitionId: 'shared' }] }],
  }
  const changed = editGameComponents(linked, level.id, actor.id, { kind: 'field', patch: { field: 'shape2d.color', value: '#123abc' } })
  const reverted = editGameComponents(changed, level.id, actor.id, { kind: 'reset', field: 'shape2d.width' })
  const resolved = resolveLevelEntities(reverted, reverted.levels[0]).entities[0]
  expect(readGameShape2D(resolved.components)).toEqual({ kind: 'line', width: 80, height: 6, color: '#123abc' })
  expect(resolved.components.find(component => component.type === 'boxCollider2d')).toMatchObject({ width: 128, height: 6 })
})

it('uses the full shape bounds when adapting the shared hexagon path', () => {
  const vertices: { x: number; y: number }[] = []
  let scaleX = 1, offsetX = 0, offsetY = 0, closed = false, filled = false
  const pushVertex = (x: number, y: number) => vertices.push({ x: scaleX * x + offsetX, y: y + offsetY })
  const context = {
    save() {}, restore() {}, beginPath() {},
    scale(x: number) { scaleX *= x },
    translate(x: number, y: number) { offsetX += scaleX * x; offsetY += y },
    moveTo: pushVertex, lineTo: pushVertex,
    closePath() { closed = true },
    fill() { filled = true },
  } as unknown as CanvasRenderingContext2D
  drawGameShape2D(context, { kind: 'polygon', width: 45, height: 16, color: '#123abc' })
  expect(vertices).toHaveLength(6)
  expect(Math.min(...vertices.map(point => point.x))).toBeCloseTo(-22.5)
  expect(Math.max(...vertices.map(point => point.x))).toBeCloseTo(22.5)
  expect(Math.min(...vertices.map(point => point.y))).toBeCloseTo(-8)
  expect(Math.max(...vertices.map(point => point.y))).toBeCloseTo(8)
  expect(closed && filled).toBe(true)
})
