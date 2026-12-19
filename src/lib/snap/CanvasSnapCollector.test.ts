import { expect, it } from 'vitest'
import { canvasSnap } from './CanvasSnapCollector'

it('returns a canvas-space correction only within the pixel threshold', () => {
  const ctx = { canvasWidth: 500, canvasHeight: 300, otherLayers: [] }
  const rect = { x: 1, y: 17, width: 20, height: 20 }
  expect(canvasSnap.snapRect(rect, ctx, 2)).toMatchObject({ snapped: true, delta: { x: -1, y: 0 } })
  expect(canvasSnap.snapRect({ ...rect, x: 13 }, ctx, 2)).toMatchObject({ snapped: false })
})
