import { describe, expect, it } from 'vitest'
import { Matrix2D } from '../Matrix2D'
import { circleTangencies, formatViewportLength, guideHelperTargets, helperAngle, pathTangencies } from './ViewportMeasurement'

describe('viewport measurement geometry', () => {
  it('measures a right angle and maps composition pixels to calibrated inches and centimeters', () => {
    expect(helperAngle({ x: 4, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 5 })).toBe(90)
    expect(helperAngle({ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 4, y: 5 })).toBeNull()
    expect(formatViewportLength(96, { unit: 'in', pixelsPerInch: 96 })).toBe('1 in')
    expect(formatViewportLength(96, { unit: 'cm', pixelsPerInch: 96 })).toBe('2.54 cm')
  })
  it('finds both analytic circle contacts and rejects interior origins', () => {
    const center = { x: 0, y: 0 }, origin = { x: 2, y: 0 }
    const contacts = circleTangencies(center, 1, origin)
    expect(contacts).toHaveLength(2)
    for (const point of contacts) {
      expect(point.x).toBeCloseTo(0.5)
      expect(Math.abs(point.y)).toBeCloseTo(Math.sqrt(3) / 2)
      expect(point.x * (origin.x - point.x) + point.y * (origin.y - point.y)).toBeCloseTo(0)
    }
    expect(circleTangencies(center, 1, center)).toHaveLength(0)
    expect(circleTangencies(center, 1, { x: 1, y: 0 })).toEqual([{ x: 1, y: 0 }])
  })
  it('solves tangency after normalizing curve coordinates and snaps only to the visible contact', () => {
    const points = pathTangencies({ closed: false, commands: [{ type: 'M', x: 0, y: 0 }, { type: 'Q', x1: 1, y1: 0, x: 2, y: 4 }] },
      Matrix2D.translation(10, -5), { x: 10, y: -6 })
    expect(points).toHaveLength(1)
    expect(points[0].x).toBeCloseTo(11)
    expect(points[0].y).toBeCloseTo(-4)
    expect(guideHelperTargets([{ id: 'tangent', kind: 'tangent', points: [{ x: 10, y: -6 }, points[0]] },
      { id: 'hidden', kind: 'point', points: [{ x: 8, y: 3 }], hidden: true }])).toEqual([
        { kind: 'tangent', point: points[0], helperId: 'tangent', partId: 'point-1', locked: false },
      ])
  })
})
