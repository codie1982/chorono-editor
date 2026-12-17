import { expect, it } from 'vitest'
import { boundaryMeasures, boxMeasures, circleMeasures, lineMeasures, setBoxArea, setCircleMeasure, setLineMeasures,
  setTriangleArea, triangleMeasures } from './measurementGeometry'

const zero = { x: 0, y: 0 }
it('resizes a 600 px segment about start, center or end without creating a global limit', () => {
  for (const [fixed, x] of [['start', 0], ['center', 200], ['end', 400]] as const) {
    const [a, b] = setLineMeasures(zero, { x: 600, y: 0 }, { length: 200 }, fixed)
    expect([a.x, b.x]).toEqual([x, x + 200])
    expect(lineMeasures(...setLineMeasures(a, b, { angle: 90 }, fixed))).toMatchObject({ angle: 90, length: 200 })
  }
  expect(() => setLineMeasures(zero, zero, { length: NaN }, 'center')).toThrow()
})

it('preserves the chosen box dimension, aspect and drag signs', () => {
  const b = { x: 100, y: 100 }
  expect(setBoxArea(zero, b, 40000, 'ratio')).toEqual({ x: 200, y: 200 })
  expect(setBoxArea(zero, b, 40000, 'width')).toEqual({ x: 100, y: 400 })
  expect(setBoxArea(zero, b, 40000, 'height')).toEqual({ x: 400, y: 100 })
  expect(setBoxArea(b, zero, 40000, 'height')).toEqual({ x: -300, y: 0 })
  expect(boxMeasures(zero, b).perimeter).toBe(400)
  expect(() => setBoxArea(zero, zero, 10, 'ratio')).toThrow()
})

it('uses a shared circle, radius, diameter and area without changing rim orientation', () => {
  const rim = { x: 6, y: 8 }
  expect(circleMeasures(zero, rim)).toEqual({ radius: 10, diameter: 20, area: 100 * Math.PI, circumference: 20 * Math.PI })
  for (const [kind, value] of [['diameter', 40], ['area', 400 * Math.PI], ['radius', 20]] as const) {
    const b = setCircleMeasure(zero, rim, kind, value)
    expect(b.x).toBeCloseTo(12)
    expect(b.y).toBeCloseTo(16)
  }
})

it('reports valid triangle area only for closed unambiguous boundaries and preserves the base projection', () => {
  const b = { x: 80, y: 0 }, c = { x: 40, y: -50 }
  expect(triangleMeasures(zero, b, c)).toMatchObject({ base: 80, height: 50, area: 2000 })
  expect(setTriangleArea(zero, b, c, 4000)).toEqual({ x: 40, y: -100 })
  expect(boundaryMeasures([zero, b, c], false).area).toBeNull()
  expect(boundaryMeasures([zero, b, c, b], true).area).toBeNull()
  expect(boundaryMeasures([zero, { x: 80, y: 75 }, b, { x: 0, y: 50 }], true).area).toBeNull()
})
