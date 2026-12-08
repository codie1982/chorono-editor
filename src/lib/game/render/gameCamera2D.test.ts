import { expect, it } from 'vitest'
import { Matrix2D } from '../../geometry/Matrix2D'
import type { GameProjectSourceV1, Level } from '../types'
import { assertGameProject } from '../validation'
import { GameSession } from '../runtime'
import { createGameCamera2D, gameCamera2DProjectedRect, gameCamera2DWorldCorners,
  gameCamera2DWorldRect, gameCamera2DWorldToDesign } from './gameCamera2D'
import { gameDisplayTransform } from './gameDisplayTransform'

const level: Level = {
  id: 'workshop', name: 'Workshop', width: 2400, height: 1200,
  entities: [], spawns: [], exits: [],
}
const design = { width: 640, height: 360 }
const camera2d = { id: 'camera', name: 'Game Camera', x: 640, y: 400, viewHeight: 360 }

it('maps an authored camera rectangle to the design area at each aspect ratio', () => {
  expect(gameCamera2DWorldRect(level, design, camera2d)).toEqual({ x: 320, y: 220, width: 640, height: 360 })
  expect(gameCamera2DWorldToDesign(level, design, camera2d).applyToPoint({ x: 960, y: 580 }))
    .toEqual({ x: 640, y: 360 })
  const portrait = { width: 360, height: 640 }
  expect(gameCamera2DWorldRect(level, portrait, camera2d)).toEqual({ x: 538.75, y: 220, width: 202.5, height: 360 })
  const center = gameCamera2DWorldToDesign(level, portrait, camera2d).applyToPoint(camera2d)
  expect(center.x).toBeCloseTo(180, 10)
  expect(center.y).toBeCloseTo(320, 10)
})

it.each([
  ['fit', { x: 593.75, y: 543.75 }], ['fill', { x: 650, y: 600 }],
  ['stretch', { x: 593.75, y: 600 }], ['integer', { x: 560, y: 510 }],
] as const)('picks the same world point through %s device placement and 2× DPI', (scaling, css) => {
  const worldToDesign = gameCamera2DWorldToDesign(level, design, camera2d)
  const device = gameDisplayTransform(design, { width: 1000, height: 900 }, scaling)
  const backing = Matrix2D.scale(2).multiply(device).multiply(worldToDesign)
  const expected = { x: css.x * 2, y: css.y * 2 }
  const source = { x: 700, y: 460 }
  expect(backing.applyToPoint(source)).toEqual(expected)
  const picked = backing.invert().applyToPoint(expected)
  expect(picked.x).toBeCloseTo(source.x)
  expect(picked.y).toBeCloseTo(source.y)
})

it('fits older levels without a camera, and seeds new cameras with the same framing', () => {
  const legacy = gameCamera2DWorldToDesign(level, design)
  const seeded = createGameCamera2D(camera2d.id, level, design)
  expect(seeded).toEqual({ ...camera2d, x: 1200, y: 600, viewHeight: 1350 })
  expect(legacy.applyToPoint({ x: 0, y: 0 })).toEqual({ x: 0, y: 20 })
  expect(gameCamera2DWorldToDesign(level, design, seeded).applyToPoint({ x: 2400, y: 1200 }))
    .toEqual({ x: 640, y: 340 })
})

it('projects the 2.5D floor around the authored XY camera center', () => {
  const world = { ...level, profile: '2.5d' as const }
  const worldToDesign = gameCamera2DWorldToDesign(world, design, camera2d)
  expect(worldToDesign.applyToPoint(camera2d)).toEqual({ x: 320, y: 180 })
  expect(worldToDesign.applyToPoint({ x: 670, y: 410 })).toEqual({ x: 340, y: 200 })
  expect(gameCamera2DProjectedRect(world, design, camera2d)).toEqual({ x: -80, y: 340, width: 640, height: 360 })
  const corners = gameCamera2DWorldCorners(world, design, camera2d)
  expect(corners).toEqual([{ x: 300, y: 380 }, { x: 620, y: 60 }, { x: 980, y: 420 }, { x: 660, y: 740 }])
  expect(corners.map(point => worldToDesign.applyToPoint(point))).toEqual([
    { x: 0, y: 0 }, { x: 640, y: 0 }, { x: 640, y: 360 }, { x: 0, y: 360 },
  ])
  expect(gameCamera2DWorldRect(world, design, camera2d)).toEqual({ x: 300, y: 60, width: 680, height: 680 })
})

it('fits the width of the projected floor with or without a seeded camera', () => {
  const world = { ...level, width: 400, height: 200, profile: '2.5d' as const }
  const square = { width: 600, height: 600 }
  const seeded = createGameCamera2D(camera2d.id, world, square)
  expect(seeded).toEqual({ ...camera2d, x: 200, y: 100, viewHeight: 600 })
  const legacy = gameCamera2DWorldToDesign(world, square)
  expect(legacy.applyToPoint({ x: 400, y: 0 })).toEqual({ x: 600, y: 350 })
  expect(legacy.applyToPoint({ x: 0, y: 200 })).toEqual({ x: 0, y: 250 })
  expect(gameCamera2DWorldToDesign(world, square, seeded)).toEqual(legacy)
})

it('validates serialized camera data and pins a separate camera in each running world', () => {
  const authoredCamera = { ...camera2d }
  const source: GameProjectSourceV1 = {
    version: 1, games: [], definitions: [], levels: [{ ...level, camera2d: authoredCamera }],
  }
  const reopened = JSON.parse(JSON.stringify(source))
  assertGameProject(reopened)
  expect(reopened.levels[0].camera2d).toEqual(camera2d)
  const old = new GameSession(source.levels[0])
  authoredCamera.x = 880
  const next = new GameSession(source.levels[0])
  expect(old.step().camera2d?.x).toBe(640)
  expect(next.frame.camera2d?.x).toBe(880)
  expect(next.frame.camera2d).not.toBe(authoredCamera)
  old.stop()
  next.stop()
  expect(() => assertGameProject({ ...source, levels: [{ ...level, camera2d: { ...camera2d, viewHeight: 0 } }] }))
    .toThrow('Invalid Camera2D in level workshop at camera2d.')
})
