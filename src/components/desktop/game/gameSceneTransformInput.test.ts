import { expect, it } from 'vitest'
import { Matrix2D } from '@/lib/geometry/Matrix2D'
import { gameTransformDragRequest, type GameSceneTransformFrame } from './gameSceneTransformInput'

const identity = Matrix2D.identity()
const frame: GameSceneTransformFrame = {
  world: identity, parentWorld: identity, pivotWorld: { x: 2.25, y: 18 },
  rootIds: ['actor'], primaryRootId: 'actor',
  localAxes: { x: { x: 1, y: 0 }, y: { x: 0, y: 1 } },
}

it('inverts a projected Move as an unclipped delta, independent of camera translation', () => {
  const view = new Matrix2D(2, 1, -2, 1, 301, -20)
  const start = { x: 12, y: 20 }
  const end = { x: -8, y: 90 }
  const result = gameTransformDragRequest({ kind: 'move', space: 'world', handle: 'x', frame,
    snap: 'off', worldToScreen: view, start }, end, false)
  // [-20,70] = 30 * [2,1] + 40 * [-2,1].
  expect(result).toEqual({ kind: 'move', space: 'world', delta: { x: 30, y: 0 } })
})

it('snaps the destination pivot in the enabled axes and keeps a click unchanged', () => {
  const drag = { kind: 'pivot', space: 'world', handle: 'x', frame, snap: 'grid',
    worldToScreen: identity, start: { x: 0, y: 0 } } as const
  expect(gameTransformDragRequest(drag, { x: 18.5, y: 9 }, false))
    .toEqual({ kind: 'pivot', space: 'world', delta: { x: 21.75, y: 0 } })
  expect(gameTransformDragRequest({ ...drag, snap: 'pixel' }, { x: 3.4, y: 99 }, false))
    .toEqual({ kind: 'pivot', space: 'world', delta: { x: 3.75, y: 0 } })
  expect(gameTransformDragRequest(drag, drag.start, false))
    .toEqual({ kind: 'pivot', space: 'world', delta: { x: 0, y: 0 } })
})

it('uses constant CSS sensitivity for scale on skewed projection axes', () => {
  const view = new Matrix2D(3, 4, -2, 1, 0, 0)
  expect(gameTransformDragRequest({ kind: 'scale', space: 'world', handle: 'x', frame,
    snap: 'off', worldToScreen: view, start: { x: 0, y: 0 } }, { x: 60, y: 80 }, false))
    .toEqual({ kind: 'scale', space: 'world', factors: { x: 2, y: 1 } })
})

it('measures Local rotation in its reflected parent frame', () => {
  const reflected = { ...frame, parentWorld: Matrix2D.scale(-2, 3), pivotWorld: { x: 0, y: 0 } }
  expect(gameTransformDragRequest({ kind: 'rotate', space: 'local', handle: 'free', frame: reflected,
    snap: 'off', worldToScreen: identity, start: { x: -20, y: 0 } }, { x: 0, y: 30 }, true))
    .toEqual({ kind: 'rotate', space: 'local', degrees: 90 })
})

it('keeps pointer transforms available at the camera scale of very large scenes', () => {
  const result = gameTransformDragRequest({ kind: 'move', space: 'world', handle: 'y', frame,
    snap: 'off', worldToScreen: Matrix2D.scale(1e-6).translate(-1000, -1000), start: { x: 0, y: 0 } }, { x: 0, y: 2 }, false)
  expect(result).toEqual({ kind: 'move', space: 'world', delta: { x: 0, y: 2e6 } })
})
